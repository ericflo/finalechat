#!/usr/bin/env node
// Exercise appearance choices across tabs, reloads and OS changes on a local fixture.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-appearance';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const context = await browser.newContext({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: 'light',
    });
    const page = await context.newPage();
    const user = { id: 'u1', email: 'ada@example.com', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
    const config = { user, push_enabled: true, attachments_enabled: true };
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      assert.equal(req.method(), 'GET');
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = value => route.fulfill({ json: value });
      if (p === '/auth/status') return json({ ...config, authenticated: true, signup: 'open' });
      if (p === '/me') return json({ ...config, counts: { pending_questions: 0, unread_threads: 0 } });
      if (p === '/events') return new Promise(() => {});
      return json({ threads: [], questions: [], sessions: [], connectors: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const other = await context.newPage();
    for (const tab of [page, other]) {
      tab.setDefaultTimeout(6000);
      tab.on('pageerror', e => errors.push(e.message));
    }
    const radio = choice => page.getByRole('radio', { name: choice, exact: true });
    const check = async (tab, theme) => {
      const bg = theme === 'light' ? 'rgb(244, 243, 240)' : 'rgb(17, 17, 20)';
      await tab.waitForFunction(({ theme, bg }) => {
        const root = getComputedStyle(document.documentElement);
        const toolbar = document.querySelectorAll('meta[name="theme-color"]');
        return getComputedStyle(document.body).backgroundColor === bg && root.colorScheme === theme && toolbar.length &&
          Array.from(toolbar).every(el => el.content === root.getPropertyValue('--bg').trim());
      }, { theme, bg });
    };

    await page.goto(base + '/settings');
    await radio('System').waitFor({ state: 'attached' });
    assert.ok(await radio('System').isChecked());
    await check(page, 'light');
    await capture('system');
    await page.emulateMedia({ colorScheme: 'dark' });
    await check(page, 'dark');
    await other.goto(base);
    await other.locator('.inbox').waitFor();
    await check(other, 'light');
    await page.getByText('Dark', { exact: true }).click();
    await check(other, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await check(page, 'dark');
    await page.reload();
    await radio('Dark').waitFor({ state: 'attached' });
    assert.ok(await radio('Dark').isChecked());
    await check(page, 'dark');
    await capture('dark');
    await radio('Dark').focus();
    await page.keyboard.press('ArrowLeft');
    assert.ok(await radio('Light').isChecked());
    await check(other, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await check(page, 'light');
    await capture('light');
    for (const w of [320, 375, 760, width]) {
      await page.setViewportSize({ width: w, height });
      assert.ok(await page.locator('.theme-choices').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.children].every(label => label.scrollWidth <= label.clientWidth + 1 && label.clientHeight >= 44)));
    }
    await page.getByText('System', { exact: true }).click();
    await check(page, 'dark');
    await check(other, 'light');
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.appearance')), null);
    // Browsers can expose localStorage but deny writes. Keep the choice
    // in memory and explain that it won't persist.
    await page.evaluate(() => {
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'fc.appearance') throw new DOMException('Storage disabled', 'QuotaExceededError');
        return save.call(this, key, value);
      };
    });
    await page.getByText('Light', { exact: true }).click();
    await check(page, 'light');
    await page.getByText(/Appearance changed for this tab only/).waitFor();
    await page.reload();
    await check(page, 'dark');
    assert.ok(await radio('System').isChecked());
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS theme, keyboard, system, persistence, toolbar, cross-tab and widths');
} finally {
  await browser.close();
  await server.close();
}
