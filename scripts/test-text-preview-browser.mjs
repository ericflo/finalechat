#!/usr/bin/env node
// Check plain-text attachment previews, retry, size limits and deletion.
// Uses the same separate Playwright installation as test-inbox-browser.mjs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-text-preview';
const now = new Date().toISOString();
const thread = { id: 'thread', title: 'Release checks', agent: 'Codex', meta: {}, unread_count: 0, pending_questions: 0, created_at: now, last_activity_at: now, last_read_at: now };
const user = { id: 'u', display_name: 'Sam', settings: { remote_mode: false, notify_all_messages: false } };
const sample = [
  'Release 1.2  /  Browser checks', '',
  '✓  Chromium    3.2s', '✓  Firefox     4.1s', '✓  WebKit      3.9s', '',
  '9 layouts passed in 11.2 seconds.', '',
  'Phone', 'Open a conversation with a pending question and check the layout with the keyboard open.', '',
  'Tablet', 'Rotate the device while reading an older page. Return from Saved and compare the first visible message.', '',
  'Desktop', 'Open a file, press Escape, and verify that the original file still has focus.', '',
  '0 failures · 0 retries', '',
].join('\n');
const files = ['release-checks.log', 'data.json', 'example.html', 'empty.txt', 'binary.txt', 'archive.zip', 'large.log', 'oversized.txt']
  .map((filename, i) => ({
    id: 'file'+i, message_id: 'm', thread_id: 'thread', filename, url: '/api/v1/attachments/'+i,
    size: i === 6 ? 2 ** 21 : Buffer.byteLength(sample), content_type: 'application/octet-stream', kind: 'file', created_at: now,
  }));
const message = { id: 'm', thread_id: 'thread', sender: 'agent', origin: 'token', body: 'The browser checks passed. Here are the details.', created_at: now, format: 'text', meta: {}, attachments: files };

try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: name === 'tablet' ? 'dark' : 'light', serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value; } } });
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
    });
    const requests = [];
    const html = '<strong>Plain text</strong><img src="/should-never-be-requested">';
    let fail = true;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      assert.notEqual(url.pathname, '/should-never-be-requested');
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      const p = url.pathname.slice(7);
      const json = data => route.fulfill({ json: data });
      if (p === '/auth/status' || p === '/me') return json({ user, counts: {}, authenticated: true, attachments_enabled: true });
      if (p === '/threads') return json({ threads: [thread] });
      if (p === '/threads/thread') return json({ thread });
      if (p === '/threads/thread/messages') return json({ messages: [message], has_more: false });
      if (p.startsWith('/attachments/')) {
        const i = Number(p.split('/').at(-1));
        requests.push(i);
        if (i === 0 && fail) return route.fulfill({ status: 503, body: 'busy' });
        const body = [sample, '{"ready":true}', html, '', Buffer.from([0, 255]), null, null, 'a'.repeat(1024*1024+1)][i];
        return route.fulfill({ body, contentType: 'application/octet-stream' });
      }
      return json({ sessions: [], questions: [], tokens: [], resources: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const panel = page.getByRole('dialog', { name: 'File preview' });
    const open = i => button('Preview ' + files[i].filename);
    const close = async () => {
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
    };
    await page.goto(base + '/t/thread');
    await open(0).waitFor();
    await capture('attachments');
    assert.deepEqual(requests, [], 'no eager reads');
    for (const i of [5, 6]) {
      assert.equal(await open(i).count(), 0);
      assert.equal(await page.getByRole('link', { name: new RegExp(files[i].filename) }).getAttribute('download'), files[i].filename);
    }
    await open(0).focus();
    await open(0).press('Enter');
    await button('Retry').waitFor();
    await capture('retry');
    fail = false;
    await button('Retry').click();
    const code = panel.locator('pre');
    assert.equal(await code.textContent(), sample);
    assert.deepEqual(requests, [0, 0]);
    assert.equal(await panel.getByRole('link', { name: 'Download original' }).getAttribute('download'), files[0].filename);
    await capture('preview');
    await page.keyboard.press('Control+f');
    const find = panel.getByRole('textbox', { name: 'Find text' });
    await find.fill('open');
    await panel.getByText('1 / 3').waitFor();
    await button('Next match').click();
    await panel.getByText('2 / 3').waitFor();
    assert.equal(await code.textContent(), sample);
    await capture('find');
    if (name === 'phone') {
      // Landscape phone with the keyboard occupying most of the screen.
      await page.setViewportSize({ width: 812, height: 190 });
      await find.focus();
      await page.waitForFunction(() => document.querySelector('dialog[open]').clientHeight === 190);
      await capture('landscape');
      assert.ok(await code.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const hit = el.querySelector('mark[aria-current]').getBoundingClientRect();
        return rect.height >= 105 && hit.top >= rect.top && hit.bottom <= rect.bottom;
      }), 'keyboard obscured the result');
      await page.setViewportSize({ width, height });
    }
    await button('Copy file contents').click();
    assert.equal(await page.evaluate(() => window.copied), sample);
    await button('Wrap lines').click();
    assert.equal(await button('Wrap lines').getAttribute('aria-pressed'), 'false');
    await button('Larger text').click();
    assert.equal(await code.evaluate(el => getComputedStyle(el).fontSize), '16px');
    await page.keyboard.press('Escape');
    await find.waitFor({ state: 'detached' });
    assert.ok(await panel.isVisible());
    await close();
    assert.ok(await open(0).evaluate(el => el === document.activeElement));
    await open(2).click();
    assert.equal(await code.textContent(), html);
    assert.equal(await code.locator('img,strong').count(), 0);
    await close();
    for (const [i, status] of [[3, 'This file is empty'], [4, 'Only UTF-8'], [7, 'too large']]) {
      await open(i).click();
      await panel.getByText(status, { exact: false }).waitFor();
      await close();
    }
    await open(1).click();
    await code.waitFor();
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm' }),
    })), thread);
    await panel.waitFor({ state: 'detached' });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS text file preview, download, retry, inert content, copy, size limits and deletion');
} finally {
  await browser.close();
  await server.close();
}
