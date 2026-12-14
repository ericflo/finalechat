#!/usr/bin/env node
// Compact relay receipts, including live delivery changes and terminal prompts.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-delivery';
await mkdir(shots, { recursive: true });
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const thread = (id, title, over = {}) => ({
  id, external_id: `demo:${id}`, title, agent: 'eagent', meta: {}, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(1), last_read_at: ago(0),
  archived_at: null, muted: false, preview: '', preview_sender: 'agent', unread_count: 0, pending_questions: 0, description: '', summary: '', title_pinned: false, description_pinned: false, activity: null, ...over,
});
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['narrow', 320, 568], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const receipts = { done: 'delivered', later: 'held', host: 'eagent', missed: 'failed', latest: 'sent' };
    const work = thread('work', 'Search ranking', { meta: {
      relay: { name: 'codex', agent: 'codex', state: 'working', target: 'codex-demo' },
      relay_receipts: receipts,
    } });
    const messages = [
      ['start', 'Please check the search results.'],
      ['answer', 'Exact title matches now appear first.', 'agent'],
      ['host', 'Keep this in the session notes.'],
      ['later', 'Test the tablet layout as well.'],
      ['missed', 'Check the filters too.'],
      ['terminal', 'Try dark mode.'],
      ['done', 'What about mobile?'],
      ['mobile', 'The two columns stack on a phone.', 'agent'],
      ['latest', 'Run the tests.'],
    ].map(([id, body, sender = 'user'], i) => ({
      id, body, sender, origin: sender === 'agent' || id === 'terminal' ? 'token' : 'session',
      saved: id === 'done', thread_id: work.id, format: 'text', meta: {}, attachments: [], created_at: ago(40 - i * 4),
    }));
    messages.find(m => m.id === 'mobile').importance = 'important';
    const missed = messages.find(m => m.id === 'missed');
    const file = { id: 'file', kind: 'file', message_id: 'missed', thread_id: 'work', size: 985,
      filename: 'filters.txt', content_type: 'text/plain', url: '/api/v1/attachments/file' };
    missed.attachments = [file];
    let requests = 0, release;
    const first = new Promise(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1/')) return route.continue();
      const json = data => route.fulfill({ json: data });
      const p = url.pathname.slice(7);
      if (p === '/messages/missed/retry') {
        assert.equal(req.method(), 'POST');
        assert.deepEqual(req.postDataJSON(), { target: 'codex-demo' });
        if (++requests === 1) {
          await first;
          return route.fulfill({ status: 502, json: { error: { code: 'storage_unavailable', message: 'Could not copy the file.' } } });
        }
        const message = { ...missed, id: 'resent', created_at: ago(0), meta: { 'finalechat.retry_of': 'missed' },
          attachments: [{ ...file, id: 'copy', message_id: 'resent', url: '/api/v1/attachments/copy' }] };
        messages.push(message);
        return json({ thread: work, message, created: true });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ authenticated: true, user });
      if (p === '/me') return json({ user, counts: { unread_threads: 0, pending_questions: 0 } });
      if (p === '/threads') return json({ threads: [work] });
      if (p === '/threads/work') return json({ thread: work });
      if (p === '/threads/work/messages') return json({ messages: url.searchParams.has('after') ? [] : messages, has_more: false });
      return json({ questions: [], sessions: [], resources: [], artifacts: [], connectors: [], subscriptions: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/t/work');
    const done = page.locator('#message-done');
    const latest = page.locator('#message-latest');
    const check = latest.locator('.delivery-check');
    const input = page.locator('.composer textarea');
    await latest.getByText('→ Codex').waitFor();
    await input.fill('Keep this draft');
    if (name === 'tablet' || name === 'desktop') {
      const bar = page.locator('.topbar');
      const checkControls = async () => {
        await bar.locator('.topbar-inner .relay-badge').waitFor();
        assert.ok((await bar.boundingBox()).height <= 58, 'the agent controls fit in the title row');
        for (const control of ['.relay-badge', '.relay-bell']) {
          assert.equal(await bar.locator(control).count(), 1);
          await bar.locator(control).click({ trial: true });
        }
      };
      await checkControls();
      if (name === 'tablet') {
        await page.getByRole('button', { name: 'Show thread list' }).tap();
        await bar.locator('.thread-overview .relay-bell').waitFor();
        await capture('pin-list');
        await page.getByRole('button', { name: 'Hide thread list' }).tap();
        await checkControls();
        assert.equal(await input.inputValue(), 'Keep this draft');
      }
    }
    await capture('sent');
    receipts.latest = 'delivered';
    work.updated_at = ago(0);
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('thread.updated', {
      data: JSON.stringify({ thread }),
    })), work);
    await check.waitFor();
    for (const mode of ['Bubbles', 'Transcript']) {
      if (mode === 'Transcript') {
        await page.evaluate(() => {
          localStorage.setItem('fc.chatLayout', 'Transcript');
          window.dispatchEvent(new StorageEvent('storage', { key: 'fc.chatLayout', newValue: 'Transcript' }));
        });
        await page.locator('.messages.transcript').waitFor();
      }
      await page.locator('#message-terminal').getByText('Terminal', { exact: true }).waitFor();
      await page.locator('#message-later').getByText('Held for the end of its turn').waitFor();
      await page.locator('#message-host').getByText('Kept for eagent').waitFor();
      await page.locator('#message-missed').getByRole('button', { name: 'Retry with 1 file' }).waitFor();
      assert.equal(await page.locator('.delivery-check').count(), 2);
      assert.ok((await done.boundingBox()).height <= 46, 'a saved message still fits one line');
      assert.ok((await latest.boundingBox()).height <= 46, 'a delivered reply still fits one line');
      assert.equal(await check.evaluate(el => getComputedStyle(el).visibility), 'visible');
      const important = page.locator('#message-mobile');
      if (mode === 'Bubbles') await important.getByRole('img', { name: 'Important' }).waitFor();
      else {
        assert.match(await important.locator('.message-more').getAttribute('aria-description'), /Important/);
        await important.locator('.important-mark').waitFor();
      }
      if (width >= 390) assert.ok((await important.boundingBox()).height <= 46, 'a short alert fits a single line');
      await capture(mode.toLowerCase());
      const more = done.locator('.message-more');
      if (await more.count()) {
        await more.locator('.saved-mark').waitFor();
        assert.match(await more.getAttribute('aria-description'), /Saved.*Codex has it/);
        await more.click();
        const menu = page.getByRole('dialog', { name: 'Message actions' });
        await menu.getByText('Codex has it').waitFor();
        await capture(mode.toLowerCase() + '-menu');
        await menu.getByRole('button', { name: 'Reuse text' }).click();
        await menu.waitFor({ state: 'hidden' });
      } else {
        await done.getByRole('img', { name: 'Codex has it' }).waitFor();
        await done.locator('.bookmark[aria-pressed="true"]').waitFor();
        await done.hover();
        await capture('toolbar');
        await done.getByRole('button', { name: 'Reuse text' }).click();
      }
      assert.equal(await input.inputValue(), 'Keep this draft\n\nWhat about mobile?');
      assert.ok(await input.evaluate(el => document.activeElement === el && el.selectionStart === el.value.length));
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      assert.ok(await page.locator('.route-pip strong').evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth), 'recipient should be fully visible');
      await capture(mode.toLowerCase() + '-reuse');
      await undo.click();
      assert.equal(await input.inputValue(), 'Keep this draft');

      // Only the selected passage is appended. A later edit retires Undo.
      await done.locator('.body').evaluate(el => {
        const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        window.getSelection().setBaseAndExtent(node, 11, node, 17);
      });
      if (await more.count()) {
        await more.click();
        await page.getByRole('button', { name: 'Use selection' }).click();
      } else {
        await done.getByRole('button', { name: 'Reuse text' }).click();
      }
      assert.equal(await input.inputValue(), 'Keep this draft\n\nmobile');
      await undo.waitFor();
      await page.keyboard.type(' version');
      await undo.waitFor({ state: 'detached' });
      assert.equal(await input.inputValue(), 'Keep this draft\n\nmobile version');
      assert.equal(requests, 0);
      await input.fill('Keep this draft');
    }
    const original = page.locator('#message-missed');
    const retry = original.locator('.receipt-retry');
    await original.evaluate(el => el.scrollIntoView({block: 'center'}));
    if (name !== 'desktop') assert.ok((await retry.boundingBox()).height >= 44);
    await retry.click();
    await original.getByText('Resending to Codex…').waitFor();
    assert.equal(await original.getByText('Not delivered').count(), 0);
    assert.ok(await retry.isDisabled());
    assert.equal(await retry.evaluate(el => getComputedStyle(el).opacity), '1');
    assert.equal(await original.getByText('Sent again').count(), 0);
    await capture('retry-wait');
    release();
    await original.getByText('Could not copy the file.').waitFor();
    assert.ok(await retry.isEnabled());
    assert.equal(await input.inputValue(), 'Keep this draft');
    await capture('retry-error');
    await retry.click();
    await original.getByText('Sent again').waitFor();
    await page.locator('#message-resent').getByText('filters.txt').waitFor();
    assert.equal(await retry.count(), 0);
    assert.equal(requests, 2);
    assert.equal(await input.inputValue(), 'Keep this draft');
    await capture('retry-ok');
    await page.reload();
    await original.getByText('Sent again').waitFor();
    assert.equal(await retry.count(), 0);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS live receipts, terminal prompts, saved status and named delivery in both layouts');
} finally {
  await browser.close();
  await server.close();
}
