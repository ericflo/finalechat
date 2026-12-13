#!/usr/bin/env node
// Exercise account editing against an isolated mock account. Never sends credentials to an external service.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-account';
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
    let fail = false;
    let hold = null;
    await page.addInitScript(() => { window.EventSource = class extends EventTarget { close() {} }; });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/me' && req.method() === 'PATCH') {
        const patch = req.postDataJSON();
        writes.push(patch);
        if (hold) await hold;
        if (fail) return json({ error: { message: 'Could not save changes.' } }, 503);
        if ('display_name' in patch) user.display_name = patch.display_name;
        return json({ user });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ ...config, authenticated: true });
      if (p === '/me') return json({ ...config, counts: {}, storage: { attachment_bytes: 392490310, attachment_quota_bytes: 1073741824 } });
      return json({ questions: [], threads: [], connectors: [], sessions: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/settings?section=account');
    const profile = page.locator('#display-name');
    const change = page.getByRole('button', { name: 'Change password', exact: true });
    const dialog = page.getByRole('dialog');
    await page.getByRole('meter').waitFor();
    await capture('account');
    await profile.fill('Unsaved name');
    await profile.press('Escape');
    assert.equal(await profile.inputValue(), user.display_name);
    assert.equal(writes.length, 0);
    await profile.fill('松'.repeat(83));
    assert.equal(await profile.inputValue(), '松'.repeat(80));
    await profile.fill('  Ada Lee  ');
    fail = true;
    await profile.press('Enter');
    await page.getByRole('alert').waitFor();
    assert.equal(await profile.inputValue(), '  Ada Lee  ');
    await capture('name-retry');
    fail = false;
    let done;
    hold = new Promise(resolve => { done = resolve; });
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText('Saving…', { exact: true }).waitFor();
    assert.ok(!await profile.isEditable());
    done();
    await page.getByText('Name saved').waitFor();
    await page.locator('.account-identity').getByText('Ada Lee', { exact: true }).waitFor();
    assert.deepEqual(writes.splice(0), [{ display_name: 'Ada Lee' }, { display_name: 'Ada Lee' }]);
    await page.locator('.toast-close').click();

    await change.click();
    await dialog.waitFor();
    await capture('password');
    const current = dialog.getByLabel('Current password', { exact: true });
    const next = dialog.getByLabel('New password', { exact: true });
    const save = dialog.getByRole('button', { name: 'Save password' });
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    assert.equal(await dialog.getAttribute('aria-label'), 'Change password');
    await page.waitForFunction(() => document.activeElement?.id === 'pw-current');
    assert.ok(await save.isDisabled());
    await current.fill('sample current value');
    await next.fill('short');
    await save.click();
    assert.equal(writes.length, 0);
    await next.fill('sample replacement');
    await page.locator('#pw-next-help .met').waitFor();
    await dialog.getByRole('button', { name: 'Show new password' }).click();
    assert.equal(await current.getAttribute('type'), 'password');
    assert.equal(await next.getAttribute('type'), 'text');
    await dialog.getByRole('button', { name: 'Show current password' }).click();
    assert.equal(await current.getAttribute('type'), 'text');
    fail = true;
    hold = new Promise(resolve => { done = resolve; });
    await save.click();
    await dialog.getByText('Saving…').waitFor();
    assert.equal(await current.getAttribute('type'), 'password');
    assert.equal(await next.getAttribute('type'), 'password');
    await page.keyboard.press('Escape');
    assert.ok(await cancel.isDisabled());
    done();
    await dialog.getByRole('alert').waitFor();
    assert.equal(await next.inputValue(), 'sample replacement');
    await capture('password-error');
    await current.fill('corrected value');
    await dialog.getByRole('alert').waitFor({ state: 'hidden' });
    fail = false;
    await next.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Password changed').waitFor();
    assert.deepEqual(writes.splice(0), [
      { current_password: 'sample current value', new_password: 'sample replacement' },
      { current_password: 'corrected value', new_password: 'sample replacement' },
    ]);
    await page.locator('.toast-close').click();
    await change.click();
    await dialog.waitFor();
    assert.equal(await current.inputValue(), '');
    assert.equal(await next.inputValue(), '');
    if (name === 'phone') {
      for (const [w, h] of [[320, 520], [740, 320], [width, height]]) {
        await page.setViewportSize({ width: w, height: h });
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await cancel.scrollIntoViewIfNeeded();
        if (w === 740) await capture('landscape');
      }
    }

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    await dialog.waitFor();
    await capture('confirm');
    assert.equal(await dialog.getAttribute('aria-label'), 'Delete your account');
    assert.ok(await dialog.getByRole('button', { name: 'Delete account' }).isDisabled());
    await dialog.getByText(user.email, { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, []);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS account controls');
} finally {
  await browser.close();
  await server.close();
}
