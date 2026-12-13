#!/usr/bin/env node
// Read receipts, live arrivals and choosing an earlier unread boundary.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-mark-unread';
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
  for (const [name, width, height] of [['phone', 320, 680], ['phone-large', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
        if (window.blocked) throw Error('Clipboard blocked');
        window.copied = text;
      } } });
    });
    const project = thread('a', 'Search ranking', { agent: 'Codex' });
    const messages = Array.from({ length: 46 }, (_, i) => ({
      id: 'm'+i, thread_id: 'a', sender: i % 2 ? 'user' : 'agent', origin: i % 2 ? 'session' : 'token',
      format: 'markdown', body: 'Build ' + (i + 312) + ' passed.', created_at: ago(48 - i), meta: {}, attachments: [],
    }));
    [
      'Title matches now come first. The most recent conversation breaks a tie.',
      'How does that work on a phone?',
      'You can still see the project name when the title wraps.',
      'Please check the tablet layout as well.',
      'Two columns fit in landscape. In portrait, results fill the screen.',
      'What about keyboard navigation?',
      'Arrow keys move through the results, and Enter opens a conversation.',
      'Can we test it with dark mode?',
    ].forEach((body, i) => { messages[38 + i].body = body; });
    const target = messages[38];
    Object.assign(project, { last_read_at: messages[41].created_at, unread_count: 2, preview: messages.at(-1).body });
    const marker = new Date(Date.parse(target.created_at) - 1).toISOString();
    const event = (name, data) => page.evaluate(([name, data]) =>
      window.stream.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(data) })), [name, data]);
    let reads = 0;
    const writes = [];
    let release;
    const firstRead = new Promise(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = data => route.fulfill({ json: data });
      const counts = { unread_threads: Number(project.unread_count > 0), pending_questions: 0 };
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts, features: [] });
      if (p === '/counts') return json({ counts });
      if (p === '/threads') return json({ threads: [project] });
      if (p === '/threads/a') return json({ thread: project });
      if (p === '/threads/a/messages') {
        const after = url.searchParams.get('after');
        return json({ messages: messages.slice(messages.findIndex(m => m.id === after) + 1), has_more: false });
      }
      if (p === '/threads/a/read') {
        if (++reads === 1) await firstRead;
        Object.assign(project, { unread_count: 0, last_read_at: ago(0) });
        return json({ thread: project });
      }
      if (p === '/threads/a/unread') {
        assert.equal(req.method(), 'POST');
        writes.push(req.postDataJSON());
        if (writes.length === 1) return route.fulfill({ status: 503, json: { error: { message: 'Could not reach the server.' } } });
        Object.assign(project, { last_read_at: marker, unread_count: 4 });
        const snapshot = { ...project };
        await event('thread.updated', { thread: project });
        const message = { ...target, id: 'new', created_at: ago(0), body: 'Dark mode passed on all three screens.' };
        messages.push(message);
        Object.assign(project, { unread_count: 5, preview: message.body, last_activity_at: message.created_at });
        await event('message.created', { thread: project, message });
        await page.waitForTimeout(100);
        return json({ thread: snapshot });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const input = page.locator('.composer textarea');
    const open = page.locator('a[href="/t/a"]').first();
    const line = page.locator('#message-m38');
    const compact = await page.evaluate(() => !matchMedia('(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))').matches);
    const choose = line.getByRole('button', { name: compact ? 'More message actions' : 'Mark unread from here' });
    const dialog = page.getByRole('dialog', { name: compact ? 'Message actions' : 'Mark unread from here' });
    await page.goto(base);
    const read = page.waitForRequest(r => r.url().endsWith('/threads/a/read'));
    await open.click();
    await read;
    await input.fill('Check keyboard shortcuts too.');
    assert.equal(await page.locator('#message-m39 .mark-unread').count(), 0);
    await line.evaluate(el => el.scrollIntoView({ block: 'center' }));
    if (name === 'desktop') await line.hover();
    await capture('actions');
    await choose.click();
    await dialog.getByText(target.body).waitFor();
    assert.equal(await dialog.getByText(target.body).evaluate(el => getComputedStyle(el.parentElement).maskImage), 'none');
    await capture('choose');
    if (compact) {
      assert.ok((await dialog.boundingBox()).height < 345, 'message actions cover too much of the conversation');
      assert.equal(await button('Copy selection').count(), 0);
    }
    await button('Cancel').click();
    await dialog.waitFor({ state: 'detached' });
    if (compact) {
      const passage = 'The most recent conversation breaks a tie.';
      await line.locator('.body p').evaluate((p, text) => {
        const range = document.createRange();
        const start = p.textContent.indexOf(text);
        range.setStart(p.firstChild, start);
        range.setEnd(p.firstChild, start + text.length);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      }, passage);
      await choose.click();
      await dialog.getByText(passage, { exact: true }).waitFor();
      await capture('selection');
      await button('Copy selection').click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.copied), passage);
      // Copy both kinds of content, including the fallback for denied access.
      const outgoing = page.locator('#message-m39');
      await outgoing.getByRole('button', { name: 'More message actions' }).click();
      await dialog.waitFor();
      assert.equal(await button('Copy selection').count(), 0, 'another message inherited the selection');
      assert.equal(await dialog.getByRole('button', { name: 'Mark unread from here' }).count(), 0);
      await dialog.getByRole('button', { name: 'Copy message', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.copied), messages[39].body);
      await page.evaluate(() => { window.blocked = true; });
      await choose.click();
      await button('Copy message link').click();
      const manual = dialog.getByLabel('Text to copy');
      assert.equal(await manual.inputValue(), base + '/t/a?m=m38');
      await capture('manual');
      await button('Back to actions').click();
      await page.evaluate(() => { window.blocked = false; });
      await button('Copy message link').click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.copied), base + '/t/a?m=m38');
    }
    const source = page.locator('#message-m39');
    if (compact) await source.locator('.message-more').click();
    await (compact ? dialog : source).getByRole('button', { name: 'Reuse text' }).click();
    assert.equal(await input.inputValue(), 'Check keyboard shortcuts too.\n\n' + messages[39].body);
    await capture('reuse');
    const undo = page.locator('.composer .undo-reuse');
    const expand = await page.locator('.composer .expand-reply').boundingBox();
    assert.ok((await undo.boundingBox()).y >= expand.y + expand.height);
    await undo.click();
    assert.equal(await input.inputValue(), 'Check keyboard shortcuts too.');
    if (name === 'desktop') await line.hover();
    await choose.click();
    await button(compact ? 'Mark unread from here' : 'Mark unread').click();
    await button('Marking…').waitFor();
    assert.deepEqual(writes, []);
    release();
    await dialog.getByRole('alert').waitFor();
    await capture('error');
    await dialog.getByRole('button', { name: 'Retry' }).click();
    await page.locator('.thread-page').waitFor({ state: 'detached' });
    assert.equal(reads, 1);
    assert.deepEqual(writes, [{ message_id: target.id }, { message_id: target.id }]);
    await page.locator('.unread-count').filter({ hasText: /^5$/ }).waitFor();
    await open.getByText(messages.at(-1).body, { exact: true }).waitFor();
    assert.equal(await page.locator('.toast').filter({ hasText: /copied/i }).count(), 0);
    await capture('inbox');
    const nextRead = page.waitForRequest(r => r.url().endsWith('/threads/a/read'));
    await open.click();
    await nextRead;
    assert.equal(await input.inputValue(), 'Check keyboard shortcuts too.');
    const divider = page.locator('.new-divider');
    assert.equal(await divider.textContent(), '5 new messages');
    assert.ok(await divider.evaluate(el => el.parentElement.nextElementSibling.id === 'message-m38'));
    assert.equal(await page.locator('.toast').count(), 0);
    await capture('returned');
    if (name === 'desktop') await line.hover();
    await choose.click();
    await dialog.waitFor();
    await event('message.deleted', { thread: project, message_id: target.id });
    await dialog.waitFor({ state: 'detached' });
    assert.equal(writes.length, 2);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS mark unread from a message, receipt ordering, retry, live arrivals, drafts and deletion');
} finally {
  await browser.close();
  await server.close();
}
