#!/usr/bin/env node
// Observe several sessions without opening, acknowledging or writing to them.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-board';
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
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const threads = [
      ['Checkout redesign', 'Codex', 'storefront', 'Waiting for a decision on the smaller screens.'],
      ['Search ranking', 'Claude Code', 'search', 'Comparing title matches with the previous results.'],
      ['iOS notifications', 'eagent', 'mobile', 'Checking delivery after a device upgrade.'],
      ['Release notes', 'Codex', 'docs', 'The changes for 1.2 are ready to review.'],
      ['Agent setup', 'Antigravity', 'onboarding', 'The installer now detects the current shell.'],
      ['Database migration', 'Claude Code', 'ledger', 'Moved the largest tables first.'],
      ['Longer battery life on tablets during trips without a connection', 'Codex', 'mobile', 'Reducing background work.'],
    ].map(([title, agent, project, description], i) => thread('t' + i, title, {
      agent, description, meta: { project: '/work/' + project }, last_activity_at: ago(i + 1),
      pending_questions: +!i, unread_count: i === 1 ? 3 : i === 3 ? 1 : 0,
      activity: ![1,2].includes(i) ? null : {
        text: i === 1 ? 'Scoring 412 results' : 'Running the device tests', kind: 'tool',
        since: ago(i * 4), at: ago(.1), expires_at: ago(-20),
      },
    }));
    const pending = { id: 'decision', thread_id: 't0', created_at: ago(1), status: 'pending',
      prompt: 'Keep the total visible while scrolling?', options: [{label:'Yes'}, {label:'No'}], allow_freeform: true,
      multi_select: false, expires_at: null, answered_at: null, answer: null, meta: {} };
    const samples = [
      ['The new payment flow is on staging.', 'How does it fit on mobile?', 'Three fewer fields and a shorter receipt.', 'Try a small phone too.', 'The order summary fits at 320px.'],
      ['I indexed the last 90 days.', 'Which result wins a tie?', 'The most recent title match.', 'Try it with short queries.', 'Two-letter searches now finish in 30 ms.'],
      ['I found a duplicate alert.', 'Only on the tablet?', 'Yes. The phone gets a single push.', 'Test after reinstalling.', 'Both devices now receive one alert.'],
      ['The changelog covers 28 changes.', 'Group them by feature.', 'I put conversations first.', 'Include the new shortcuts.', 'Added a shortcuts section.'],
      ['The installer runs on Linux.', 'Can we include macOS?', 'Yes, both shell profiles work.', 'Check a clean install.', 'A fresh account can send its first message.'],
      ['Backfill started.', 'Are writes still available?', 'Yes. The read replica is caught up.', 'How many rows are left?', 'All 2.4 million rows are verified.'],
      ['Power usage fell by 18%.'],
    ];
    const messages = samples.map((lines, i) => lines.map((body, j) => ({
      id: 'm' + i + '-' + j, thread_id: 't' + i, body, sender: j % 2 ? 'user' : 'agent', origin: j % 2 ? 'session' : 'token',
      format: 'markdown', importance: 'normal', meta: {}, created_at: ago(i + lines.length - j),
      attachments: i === 3 && j === 4 ? [{ kind:'file', filename:'notes.md', id:'f', url:'/file' }] : [],
    })));
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const writes = [];
    let mode = 'slow';
    let active = threads;
    let owner = user;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = data => route.fulfill({ json: data });
      if (p === '/threads/lookup') return json({ threads: threads.filter(t => route.request().postDataJSON().ids.includes(t.id)) });
      if (route.request().method() !== 'GET') writes.push(p);
      if (p === '/auth/status') return json({ authenticated: true, user: owner, features: [] });
      if (p === '/me') return json({ user: owner, counts: { unread_threads: 2, attention: 3, pending_questions: 1 }, features: [] });
      if (p === '/threads') return json({ threads: url.searchParams.has('archived') ? [] : active, next_cursor: active.length < threads.length ? "more" : null });
      if (p === '/questions') return json({ questions: [pending] });
      if (p === '/live-sessions') return json({ sessions: active.slice(0, 3).map(t => ({ thread_id:t.id })) });
      const hit = /^\/threads\/t(\d)(.*)$/.exec(p);
      if (hit) {
        const i = Number(hit[1]);
        if (hit[2] === '/messages') {
          if (mode === 'slow' && i === 1) await gate;
          if (mode === 'failed' && i === 2) return route.fulfill({ status: 503, json: {} });
          return json({ messages: messages[i], has_more: false });
        }
        if (hit[2] === '/questions') return json({ questions: !i ? [pending] : [] });
        return json({ thread: threads[i] });
      }
      if (p.startsWith('/messages/')) return json({ message: messages.flat().find(m => p.endsWith(m.id)) });
      return json({ resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    const emit = (event, data) => page.evaluate(([name, payload]) =>
      window.stream.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(payload) })), [event, data]);
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto(base);
    const board = page.getByRole('link', { name: 'Live board' });
    await board.waitFor();
    if (name === 'phone') {
      for (const w of [320, 365, 590, 842, 992, 1010, 1150]) {
        await page.setViewportSize({ width:w, height });
        const input = await page.locator('.inbox-tools .search input').boundingBox();
        assert.ok(input.width >= 80, 'search width ' + input.width + ' at ' + w);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'inbox overflow at ' + w);
      }
      await page.setViewportSize({ width, height });
    }
    await board.click();
    const tiles = page.locator('.board-tile');
    const search = page.getByRole('article', { name: 'Search ranking' });
    await tiles.nth(5).waitFor();
    await search.locator('.spinner').waitFor();
    const update = { ...messages[1][4], id: 'fresh', created_at: ago(0), body: 'Title matches now come first.' };
    await emit('message.created', { message: update, thread: threads[1] });
    await emit('message.created', { message: update, thread: threads[1] });
    await emit('message.deleted', { message_id: 'm1-2', thread: threads[1] });
    mode = 'ok';
    release();
    await search.getByText(/finish in 30 ms/).waitFor();
    assert.equal(await search.getByText(/Title matches now/).count(), 1);
    assert.equal(await search.getByText(/most recent title/).count(), 0);
    await tiles.last().locator('.board-line').last().waitFor();
    assert.equal(await tiles.last().locator('.board-line:visible').count(), name === 'phone' ? 3 : 5);
    await capture('board');
    await emit('message.deleted', { message_id: 'fresh', thread: threads[1] });
    await search.getByText(/Title matches now/).waitFor({ state: 'detached' });
    mode = 'failed';
    await button('Refresh board').click();
    const retry = page.locator('.board-retry');
    await retry.waitFor();
    await capture('retry');
    mode = 'ok';
    await retry.click();
    await retry.waitFor({ state: 'detached' });
    await button('Choose threads').click();
    await button('Clear').click();
    const chooser = page.getByRole('dialog');
    await chooser.getByText('Search ranking').click();
    const field = chooser.getByRole('searchbox');
    await field.fill('mobile');
    await chooser.getByText(/Longer battery/).click();
    await capture('select');
    await button('Save board').click();
    await page.waitForFunction(() => document.querySelectorAll('.board-tile').length === 2);
    assert.deepEqual(await tiles.locator('.board-title strong').allTextContents(), [threads[1].title, threads[6].title]);
    active = threads.slice(0, 5);
    await page.reload();
    await tiles.nth(1).getByText(/Power usage/).waitFor();
    await capture('pair');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      await capture('narrow');
      assert.ok((await tiles.nth(1).boundingBox()).width >= 300);
      await page.setViewportSize({ width, height });
    }
    assert.deepEqual(writes, []);
    await tiles.nth(1).locator('.board-line').click();
    await page.locator('#message-m6-0').waitFor();
    assert.ok(page.url().endsWith('/t/t6?from=board&m=m6-0'));
    await button('Back').click();
    await tiles.nth(1).waitFor();
    await button('Choose threads').click();
    await button('Use suggested').click();
    await page.locator('.board-foot.decision').click();
    await page.locator('.question.highlight').waitFor();
    assert.deepEqual(writes, []);
    await button('Back').click();
    await page.locator('.board-foot.decision').waitFor();
    await page.evaluate(() => localStorage.setItem('fc.board.u1', '["t6"]'));
    owner = { ...user, id: 'u2' };
    await page.reload();
    await page.locator('.board-foot.decision').waitFor();
    assert.equal(await tiles.getByText(/Power usage/).count(), 0);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS live board, in-flight changes, retry, device selection and reading without acknowledgements');
} finally {
  await browser.close();
  await server.close();
}
