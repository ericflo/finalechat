#!/usr/bin/env node
// Exercise installation from Settings without opening a native system prompt.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-install';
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
    const config = { user, push_enabled: true, attachments_enabled: true, version: 'main-20261213005544-133544671e06' };
    await page.addInitScript(name => {
      window.EventSource = class extends EventTarget { close() {} };
      if (name === 'phone') Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' });
      if (name === 'tablet') {
        Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
      }
    }, name);
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ ...config, authenticated: true, signup: 'open' });
      if (p === '/me') return json({ ...config, counts: { pending_questions: 0, unread_threads: 0 },
        storage: { attachment_bytes: 392490310, attachment_quota_bytes: 1073741824 } });
      if (p === '/events') return new Promise(() => {});
      return json({ subscriptions: [], tokens: [], threads: [], questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };

    await page.goto(base + '/settings');
    await page.getByText('Push on this device').waitFor();
    const button = name => page.getByRole('button', { name });
    const install = button(/^Install Finalechat/);
    const dialog = page.getByRole('dialog', { name: 'Install Finalechat' });
    const prompt = () => page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = () => {
        window.calls++;
        return new Promise((resolve, reject) => { window.finish = resolve; window.fail = reject; });
      };
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    if (name === 'desktop') {
      await page.evaluate(() => { window.calls = 0; });
      assert.ok(await prompt());
      await install.waitFor();
      assert.equal(await page.evaluate(() => window.calls), 0);
    }
    await capture('general');
    if (name !== 'desktop') {
      await button('How to install').click();
      await dialog.getByText('Open Share in Safari').waitFor();
      await capture('guide');
      await page.setViewportSize({ width: 320, height: 568 });
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await capture('compact');
      await page.setViewportSize({ width, height });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.ok(await button('How to install').evaluate(el => document.activeElement === el));
    }
    await page.getByRole('link', { name: 'Help', exact: true }).click();
    await page.getByText('Install Finalechat').waitFor();
    await capture('help');
    if (name === 'desktop') {
      await install.click();
      assert.ok(await install.isDisabled());
      await page.evaluate(() => window.finish({ outcome: 'dismissed' }));
      await page.getByText(/Installation cancelled/).waitFor();
    }
    await install.click();
    await dialog.waitFor();
    await capture('steps');
    await button('Got it').click();
    if (name === 'desktop') {
      assert.equal(await page.evaluate(() => window.calls), 1);
      await prompt();
      await install.click();
      await page.evaluate(() => window.fail(new Error('Unavailable')));
      await page.getByText(/Couldn’t open the installer/).waitFor();
      await prompt();
      await install.click();
      await page.evaluate(() => { window.oldFinish = window.finish; });
      await prompt();
      await install.click();
      await page.evaluate(() => window.oldFinish({ outcome: 'dismissed' }));
      await page.getByText(/Waiting for your browser/).waitFor();
      await page.evaluate(() => {
        window.dispatchEvent(new Event('appinstalled'));
        window.finish({ outcome: 'accepted' });
      });
      await page.getByText(/installed on this device/).waitFor();
      assert.equal(await page.evaluate(() => window.calls), 4);
      assert.ok(await install.isDisabled());
    }
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await page.getByText('Getting started').waitFor();
    assert.equal(await install.count(), 0);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS iPhone and iPad guides, one-use install prompts, dismissal, failure, completion and standalone mode');
} finally {
  await browser.close();
  await server.close();
}
