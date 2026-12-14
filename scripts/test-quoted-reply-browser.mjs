#!/usr/bin/env node
// Quoted replies can refer to a message outside the current page of history.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-quoted-reply';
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
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const work = thread('work', 'Search ranking');
    const quote = 'Two-letter searches take 30 ms, down from 85 ms.';
    const original = {
      id: 'earlier', thread_id: 'work', sender: 'agent', format: 'markdown', created_at: ago(180), meta: {},
      body: '### Search timing\n\nI ran 1,000 searches against the same index on each device.\n\n' +
        '**Two-letter searches** take 30 ms, down from 85 ms. Longer queries stayed within 2 ms of their previous times.\n\n' +
        '| Device | Before | After |\n|---|---:|---:|\n| Phone | 85 ms | 30 ms |\n| Tablet | 52 ms | 19 ms |\n| Laptop | 28 ms | 11 ms |',
      attachments: [{ id: 'file1', kind: 'image', width: 192, height: 192, filename: 'sample.png', url: '/icons/icon-192.png' }],
    };
    const reply = { id: 'reply', thread_id: 'work', sender: 'user', origin: 'session', format: 'markdown',
      body: '> ' + quote + '\n\nWhat about the slowest 5%?', created_at: ago(3), meta: { 'finalechat.reply_to': 'earlier' } };
    const recent = [
      { ...reply, id: 'manual', meta: {}, body: '> Can we keep the latency below 50 ms?\n\nLet’s check.', created_at: ago(11) },
      { ...original, id: 'repeat', body: quote, attachments: [], created_at: ago(8) },
      reply,
      { ...original, id: 'answer', body: 'On the phone, the slowest 5% take at least **48 ms**.', attachments: [], created_at: ago(2) },
    ];
    let source = original, fails = true, requests = 0, release;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: {}, features: [] });
      if (p === '/threads') return json({ threads: [work] });
      if (p === '/threads/work') return json({ thread: work });
      if (p === '/threads/work/messages') return json({ messages: recent, has_more: true });
      if (p === '/messages/earlier' || p === '/messages/timing') {
        requests++;
        if (fails) return json({ error: { message: 'Offline.' } }, 503);
        if (release) await release;
        return json({ message: source });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    await page.goto(base + '/t/work');
    const open = page.getByRole('button', { name: /^View original message/ });
    const panel = page.getByRole('dialog', { name: 'Original message' });
    const close = panel.getByRole('button', { name: 'Close', exact: true });
    await open.waitFor();
    assert.equal(await page.locator('#message-manual blockquote button').count(), 0);
    assert.equal(requests, 0);
    await open.click();
    const retry = panel.getByRole('button', { name: 'Retry' });
    await retry.waitFor();
    assert.equal(await panel.locator('blockquote').textContent(), quote);
    fails = false;
    await retry.click();
    await panel.getByText('Search timing').waitFor();
    assert.equal((await panel.locator('mark.quoted-passage').allTextContents()).join(''), quote);
    await panel.locator('img').evaluate(img => img.decode());
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await capture('earlier');
    await panel.getByRole('button', { name: 'Open sample.png' }).click();
    const viewer = page.getByRole('dialog', { name: 'Image viewer' });
    await viewer.waitFor();
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await panel.isVisible());
    await panel.getByRole('button', { name: 'Show in thread' }).click();
    await page.locator('#message-earlier').waitFor();
    await capture('jump');
    assert.match(page.url(), /[?&]m=earlier/);
    source = { ...original, thread_id: 'another', body: 'Never display this' };
    await open.click();
    const unavailable = panel.getByText(/no longer available/);
    await unavailable.waitFor();
    assert.equal(await page.getByText('Never display this').count(), 0);
    await close.click();

    // A deletion can arrive before the original GET finishes.
    source = original;
    let finish;
    release = new Promise(resolve => { finish = resolve; });
    const started = page.waitForRequest('**/messages/earlier');
    await open.click();
    await started;
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'earlier' }),
    })), work);
    await unavailable.waitFor();
    finish();
    await page.locator('#message-earlier').waitFor({ state: 'detached' });
    assert.equal(await panel.locator('.original-content').count(), 0);
    await close.click();
    // A restored draft can point into an older report. The two-line
    // preview should still open the exact source, including a selection
    // which crossed paragraph boundaries before its whitespace collapsed.
    const lines = [
      'The median fell from 85 ms to 30 ms after the cache warmed up.',
      'The slowest request still took 180 ms on the phone.',
    ];
    const passage = lines.join(' ');
    const draft = 'Can we speed up that last request?';
    source = { ...original, id: 'timing', body:
      '### First run on a phone\n\n' + lines[0] + '\n\nThe **slowest request** still took 180 ms on the phone.\n\nThe desktop run stayed below 12 ms.',
      attachments: [] };
    await page.evaluate(({ passage, draft }) => {
      localStorage.setItem('fc.draft.reply.u1.work', '> ' + passage + '\n\n' + draft);
      localStorage.setItem('fc.draft.quote.u1.work', JSON.stringify({ replyTo: 'timing', quote: passage }));
    }, { passage, draft });
    const before = requests;
    await page.goto(base + '/t/work');
    const preview = page.locator('#quoted-text button');
    await preview.waitFor();
    assert.equal(await preview.locator('bdi').textContent(), passage);
    assert.ok(await preview.evaluate(el => el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1));
    assert.equal(await page.locator('.composer textarea').inputValue(), draft);
    await capture('draft');
    assert.equal(requests, before, 'a restored draft must not fetch anything until opened');
    await preview.click();
    await panel.getByText('First run on a phone').waitFor();
    assert.ok(requests > before);
    await capture('draft-quote');
    const marked = await panel.locator('mark.quoted-passage').allTextContents();
    assert.equal(marked.join('').replace(/\s+/g, ' '), passage);
    await close.click();
    assert.equal(await page.locator('.composer textarea').inputValue(), draft);
    source = { ...source, format: 'text', body: 'Search timing\n\n' + lines.join('  \n\n') + '\nEnd.' };
    await preview.click();
    await panel.locator('mark.quoted-passage').first().waitFor();
    assert.equal((await panel.locator('mark.quoted-passage').allTextContents()).join(' ').replace(/\s+/g, ' '), passage);
    await close.click();

    // Only a linked excerpt belongs to the original author. Hand-written
    // blockquotes stay visible, and a file-only reply shows its filename.
    recent.push({ ...reply, id: 'file-reply', body: '> ' + quote, created_at: ago(1),
      attachments: [{ id: 'file2', kind: 'file', filename: 'timings.csv' }] });
    await page.goto(base + '/');
    await page.getByRole('button', { name: 'Actions for Search ranking' }).click();
    await page.getByRole('dialog', { name: 'Thread actions' }).getByRole('button', { name: 'Preview', exact: true }).click();
    const inline = page.getByRole('region', { name: 'Thread preview' });
    const read = inline.getByRole('button', { name: 'What about the slowest 5%?', exact: true });
    await read.waitFor();
    await inline.getByRole('button', { name: 'timings.csv', exact: true }).waitFor();
    await inline.getByRole('button', { name: /Can we keep the latency below 50 ms/ }).waitFor();
    await capture('preview');
    await read.click();
    const full = page.getByRole('dialog', { name: 'Read preview' });
    await full.locator('blockquote').getByText(quote).waitFor();
    await full.getByText('What about the slowest 5%?').waitFor();
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS quoted replies, retry, archived original, attachments, jump, isolation and removal');
} finally {
  await browser.close();
  await server.close();
}
