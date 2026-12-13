#!/usr/bin/env node
// Exercise notification management with simulated subscriptions. No push service is contacted.
// Uses the same separate Playwright installation as test-home-browser.mjs.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-devices';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block',
      colorScheme: engine === 'webkit' ? 'dark' : 'light',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));

    const user = { id: 'sample', email: 'ada@example.com', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
    const now = new Date().toISOString();
    const config = { user, push_enabled: true, attachments_enabled: true, version: 'main-20261213005544-133544671e06' };
    const phone = { id: 'phone', endpoint: 'local-demo', user_agent: 'iPhone Safari', created_at: now, last_success_at: now, failure_count: 0 };
    const remote = { ...phone, id: 'desktop', endpoint: 'remote-demo', user_agent: 'Windows Chrome/128.0', failure_count: 2 };
    const work = { ...phone, id: 'laptop', endpoint: 'laptop-demo', user_agent: 'Macintosh Firefox/130', last_success_at: null };
    let devices = [remote, phone, work];
    let fail = false;
    const tests = [];
    const removed = [];
    await page.addInitScript(() => {
      window.subscription = { endpoint: 'local-demo', toJSON: () => ({ endpoint: 'local-demo' }),
        unsubscribe: async () => { window.subscription = null; return true; } };
      const pushManager = { getSubscription: async () => window.subscription };
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(window, 'Notification', { value: { permission: 'granted' } });
      Object.defineProperty(navigator.serviceWorker, 'ready', { value: Promise.resolve({ pushManager }) });
    });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/push/subscriptions' && req.method() === 'POST') return json({ subscription: phone });
      if (p === '/push/subscriptions' && req.method() === 'DELETE') {
        const { endpoint } = req.postDataJSON();
        removed.push(endpoint);
        if (fail) return json({ error: { message: 'Service unavailable' } }, 503);
        devices = devices.filter(d => d.endpoint !== endpoint);
        return json({ ok: true });
      }
      if (p.startsWith('/push/') && p.endsWith('/test') && req.method() === 'POST') {
        tests.push(p);
        if (fail) return json({ error: { message: 'No longer subscribed' } }, 404);
        return json({ ok: true, devices: p === '/push/test' ? devices.length : 1 }, 202);
      }
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ ...config, authenticated: true });
      if (p === '/me') return json({ ...config, counts: {} });
      if (p === '/events') return new Promise(() => {});
      if (p === '/push/subscriptions') return fail
        ? json({ error: { message: 'Unavailable' } }, 503) : json({ subscriptions: devices });
      return json({ questions: [], threads: [], connectors: [], sessions: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/settings');
    const rows = page.locator('.device-row');
    await rows.getByText('This device').waitFor();
    await rows.last().scrollIntoViewIfNeeded();
    await capture('devices');
    assert.match(await rows.first().innerText(), /iPhone · Safari/);
    const devicesPanel = page.getByRole('region', { name: 'Notification devices' });
    const action = name => devicesPanel.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog');
    const confirm = name => dialog.getByRole('button', { name, exact: true });
    const desktopTest = action('Test Windows · Chrome');
    const refresh = action('Refresh devices');
    const dismissToasts = async () => {
      while (await page.locator('.toast-close').count()) await page.locator('.toast-close').first().click();
    };
    if (name === 'phone') {
      for (const w of [320, 360, 390, 768, width]) {
        await page.setViewportSize({ width: w, height });
        assert.ok(await devicesPanel.evaluate(el => [el, ...el.querySelectorAll('.device-row,.device-tools')].every(n => n.scrollWidth <= n.clientWidth + 1)));
      }
    }
    await desktopTest.click();
    await page.getByText('Test queued for Windows · Chrome').waitFor();
    assert.deepEqual(tests, ['/push/subscriptions/desktop/test']);
    assert.ok(await rows.getByText('2 failed deliveries').isVisible());
    devices = devices.map(d => d.id === 'desktop' ? { ...d, failure_count: 0, last_success_at: now } : d);
    await rows.getByText('2 failed deliveries').waitFor({ state: 'hidden' });
    await action('Test all').click();
    await page.getByText('Test queued for 3 devices').waitFor();
    assert.equal(tests[1], '/push/test');
    await dismissToasts();
    await action('Remove Windows · Chrome').click();
    await dialog.getByText('Remove Windows · Chrome?').waitFor();
    await capture('remove');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(removed, []);

    fail = true;
    await refresh.click();
    await devicesPanel.getByRole('alert').waitFor();
    assert.equal(await rows.count(), 3);
    await capture('retry');
    fail = false;
    await action('Retry').click();
    await devicesPanel.getByRole('alert').waitFor({ state: 'hidden' });
    await action('Remove Windows · Chrome').click();
    await confirm('Remove device').click();
    await desktopTest.waitFor({ state: 'hidden' });
    assert.deepEqual(removed, ['remote-demo']);
    assert.equal(await rows.count(), 2);
    assert.equal(await page.evaluate(() => window.subscription.endpoint), 'local-demo');
    await dismissToasts();
    await action('Turn off notifications on this device').click();
    await confirm('Turn off').click();
    await rows.getByText('This device').waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('switch', { name: 'Push notifications' }).getAttribute('aria-checked'), 'false');
    assert.deepEqual(removed, ['remote-demo', 'local-demo']);
    assert.equal(await page.evaluate(() => window.subscription), null);
    assert.equal(await action('Test all').count(), 0);
    assert.equal(await rows.count(), 1);
    await action('Test Mac · Firefox').click();
    await page.getByText('Test queued for Mac · Firefox').waitFor();
    assert.equal(tests[2], '/push/subscriptions/laptop/test');
    await dismissToasts();
    fail = true;
    await action('Test Mac · Firefox').click();
    await page.getByText('No longer subscribed').waitFor();
    assert.equal(tests[3], '/push/subscriptions/laptop/test');
    assert.equal(tests.filter(p => p === '/push/test').length, 1, 'a missing device never falls back to a broadcast');
    await devicesPanel.getByRole('alert').waitFor();
    fail = false;
    devices = [];
    await action('Retry').click();
    await devicesPanel.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS notification devices');
} finally {
  await browser.close();
  await server.close();
}
