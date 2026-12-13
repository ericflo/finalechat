#!/usr/bin/env node
// Exercise overlapping preference changes and account updates against a simulated server.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-preferences';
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
    const config = { user, push_enabled: false, attachments_enabled: true, version: 'main-20261213005544-133544671e06' };
    const writes = [];
    let finishFirst, finishFourth, finishSixth;
    const fourth = new Promise(resolve => { finishFourth = resolve; });
    const sixth = new Promise(resolve => { finishSixth = resolve; });
    const slow = new Promise(resolve => { finishFirst = resolve; });
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/settings' && req.method() === 'PATCH') {
        const patch = req.postDataJSON();
        writes.push(patch);
        if (writes.length === 1) {
          await slow;
          return json({ error: { code: 'busy', message: 'Couldn’t save notification preferences.' } }, 503);
        }
        user.settings = { ...user.settings, ...patch };
        const settings = user.settings;
        if (writes.length === 4) await fourth;
        else if (writes.length === 6) await sixth;
        return json({ settings });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ ...config, authenticated: true });
      if (p === '/me') return json({ ...config, counts: { unread_threads: 0, pending_questions: 0 } });
      return json({ questions: [], threads: [], connectors: [], sessions: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/settings');
    const notify = page.getByRole('switch', { name: 'Notify for every message' });
    const remote = page.getByRole('switch', { name: 'Remote mode' });
    const value = async (switchEl, expected) => {
      assert.equal(await switchEl.getAttribute('aria-checked'), String(expected));
    };
    const snapshot = async () => page.evaluate(() => JSON.parse(localStorage.getItem('fc.snapshot')).settings);
    await notify.click();
    assert.ok(await notify.isDisabled());
    assert.ok(await remote.isEnabled());
    await remote.click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot'))?.settings.remote_mode === true);
    assert.deepEqual(await snapshot(), { notify_all_messages: false, remote_mode: true });
    await capture('saving');
    finishFirst();
    await page.getByText('Couldn’t save notification preferences.').waitFor();
    await capture('retry');
    await value(remote, true);
    await value(notify, false);
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByRole('alert').waitFor({ state: 'hidden' });
    await page.getByText('Saving…').waitFor({ state: 'hidden' });
    await value(notify, true);
    await value(remote, true);
    assert.deepEqual(writes, [{ notify_all_messages: true }, { remote_mode: true }, { notify_all_messages: true }]);

    // The first success comes back last with an older value for the other
    // field. The inbox sees the same pending request as the settings screen.
    await remote.click();
    await page.waitForFunction(() => document.querySelector('.replies [role=switch]').disabled);
    await notify.click();
    await page.waitForFunction(() => !document.querySelector('.preference:not(.replies) [role=switch]').disabled);
    await value(notify, false);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const chip = page.locator('.remote-chip');
    await chip.waitFor();
    assert.ok(await chip.isDisabled());
    assert.equal(await chip.innerText(), 'Saving…');
    finishFourth();
    await page.getByRole('button', { name: 'Remote off', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await value(remote, false);
    await value(notify, false);
    assert.deepEqual(user.settings, { remote_mode: false, notify_all_messages: false });

    // A settings update from a second device arrives before a REST response.
    await notify.click();
    await page.waitForFunction(() => document.querySelector('.preference:not(.replies) [role=switch]').disabled);
    user.settings = { notify_all_messages: true, remote_mode: true };
    await page.evaluate(settings => window.stream.dispatchEvent(new MessageEvent('settings.updated', {
      data: JSON.stringify({ settings }),
    })), user.settings);
    await value(remote, true);
    finishSixth();
    await page.getByText('Saving…').waitFor({ state: 'hidden' });
    await value(remote, true);
    await value(notify, true);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot')).settings.notify_all_messages);
    assert.deepEqual(await snapshot(), user.settings);
    await capture('saved');
    assert.equal(writes.length, 6);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS overlapping notification and remote preferences");
} finally {
  await browser.close();
  await server.close();
}
