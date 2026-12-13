#!/usr/bin/env node
// Exercise installation from Settings without opening a native system prompt.
// Uses the same separate Playwright installation as test-home-browser.mjs.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-install';
await mkdir(shots, { recursive: true });
// Serve an in-memory production bundle at both origins. A dev server would
// try to open HMR sockets to the simulated public host.
const { output } = await build({
  root: path.join(root, 'web'), configFile: false, plugins: [react()], logLevel: 'warn',
  build: { write: false },
});
const files = new Map(output.map(f => ['/' + f.fileName, f.type === 'chunk' ? f.code : f.source]));
const base = 'http://127.0.0.1:8787';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
// Use a local fixture with a non-loopback origin for the device QR code.
const site = 'https://inbox.example.test:8443';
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
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
      window.EventSource = class extends EventTarget { close() {} };
      if (name === 'phone') Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' });
      if (name === 'tablet') {
        Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
      }
    }, name);
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.ok(url.origin === base || url.origin === site, url.origin);
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') {
        if (req.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: files.get('/index.html') });
        if (files.has(url.pathname)) return route.fulfill({
          contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: files.get(url.pathname),
        });
        if (url.pathname === '/icons/icon-192.png') return route.fulfill({
          contentType: 'image/png', body: await readFile(path.join(root, 'web/public/icons/icon-192.png')),
        });
        return route.fulfill({ status: 404 });
      }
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
    const other = button('Open on another device');
    assert.equal(await other.count(), 0, 'loopback URLs cannot be used on another device');
    await page.goto(site + '/settings?section=help&example=private#ignore-this');
    await other.click();
    const qr = page.getByRole('img', { name: /QR code/ });
    await qr.evaluate(el => el.decode());
    await capture('qr');
    if (name === 'phone') {
      await page.setViewportSize({ width: 568, height: 320 });
      await capture('landscape');
      assert.ok(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
      await page.setViewportSize({ width, height });
    }
    assert.equal(await page.locator('.device-address span').innerText(), site + '/');
    await button('Copy site address').click();
    assert.equal(await page.evaluate(() => window.copied), site + '/');
    await page.keyboard.press('Escape');
    await qr.waitFor({ state: 'detached' });
    assert.ok(await other.evaluate(el => document.activeElement === el));

    await page.goto(site + '/homepage#setup');
    await page.locator('#setup').evaluate(el => el.scrollIntoView());
    const phone = button('Open on phone');
    if (name === 'phone') {
      assert.equal(await phone.count(), 0);
    } else {
      await phone.waitFor();
      await capture('setup');
      await phone.click();
      await qr.evaluate(el => el.decode());
      await capture('scan');
      await button('Close QR code').click();
      await qr.waitFor({ state: 'detached' });
      assert.ok(await phone.evaluate(el => document.activeElement === el));
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS iPhone and iPad guides, one-use install prompts, dismissal, failure, completion, standalone mode and device links');
} finally {
  await browser.close();
}
