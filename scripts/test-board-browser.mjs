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
    threads.forEach((t, i) => { t.preview = samples[i].at(-1); });
    const others = [
      ['Receipt generator', 'storefront', 'Waiting for the browser tests.'],
      ['Daily backups', 'ledger', 'Verified the restore on a clean database.'],
      ['Onboarding illustrations', 'design', 'Comparing three color palettes.'],
      ['Desktop navigation', 'desktop', 'The sidebar remembers its width.'],
      ['Photo uploads', 'mobile', 'Upload time fell from 11 to 4 seconds.'],
      ['Shared shortcuts', 'editor', 'All three browsers passed.'],
      ['Japanese translation', 'localization', 'The guide is ready for review.'],
      ['Search indexing', 'search', 'Rebuilt the local index.'],
      ['Offline recovery', 'client', 'The restore kept unsent drafts.'],
      ['Keyboard shortcuts', 'docs', 'The help page has a printable list.'],
      ['Catalog export', 'storefront', 'Exported 124 products.'],
    ];
    for (const [title, project, preview] of others) {
      const i = threads.length;
      threads.push(thread('t'+i, title, {preview, meta:{ project:'/work/'+project }, last_activity_at:ago(i*8)}));
      messages.push([{...messages[0][0], thread_id:'t'+i, id:'m'+i+'-0', body:preview}]);
    }
    const reads = [];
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
      if (p === '/counts') return json({ counts: { unread_threads: 2, attention: 2, pending_questions: 0 } });
      if (p === '/me') return json({ user: owner, counts: { unread_threads: 2, attention: 3, pending_questions: 1 }, features: [] });
      if (p === '/threads') return json({ threads: url.searchParams.has('archived') ? [] : active, next_cursor: active.length < threads.length ? "more" : null });
      if (p === '/questions') return json({ questions: [pending] });
      if (p === '/live-sessions') return json({ sessions: active.slice(0, 3).map(t => ({ thread_id:t.id })) });
      if (p === '/questions/decision/answer') {
        const answer = route.request().postDataJSON();
        assert.deepEqual(answer.selected, ['Yes']);
        return json({ question: { ...pending, status:'answered', answer, answered_at:ago(0) },
          thread: {...threads[0], pending_questions:1, preview:'Yes'},
          message: {...messages[0][3], id:'answer', body:'Yes', created_at:ago(0)} });
      }
      const hit = /^\/threads\/t(\d+)(.*)$/.exec(p);
      if (hit) {
        const i = Number(hit[1]);
        if (hit[2] === '/read') {
          threads[i].unread_count = 0;
          threads[i].last_read_at = ago(0);
        }
        if (hit[2] === '/messages') {
          reads.push(i);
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
    const board = page.getByRole('link', { name: 'Watchlist' });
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
    const rows = page.locator('.watch-row');
    const search = page.getByRole('article', { name: 'Search ranking' });
    await rows.nth(17).waitFor();
    await capture('watchlist');
    assert.deepEqual(reads, [], 'the watchlist only needs inbox data');
    const complete = await rows.evaluateAll(items => items.filter(row => row.getBoundingClientRect().bottom <= innerHeight).length);
    console.log(name, complete, 'visible sessions');
    assert.ok(complete >= (name === 'phone' ? 12 : 16));
    await button('Preview Search ranking').click();
    await search.locator('.spinner').waitFor();
    const report = 'Title matches now come first.\n\n' + 'I repeated the title search with three queries.\n'.repeat(32) +
      '\n**All three passed.**';
    const update = { ...messages[1][4], id: 'fresh', created_at: ago(0), body: report };
    await emit('message.created', { message: update, thread: threads[1] });
    await emit('message.created', { message: update, thread: threads[1] });
    await emit('message.deleted', { message_id: 'm1-2', thread: threads[1] });
    mode = 'ok';
    release();
    await search.locator('.board-line').filter({ hasText:/finish in 30 ms/ }).waitFor();
    assert.equal(await search.getByText(/Title matches now/).count(), 1);
    assert.equal(await search.getByText(/most recent title/).count(), 0);
    assert.deepEqual(reads, [1]);
    await capture('expanded');
    assert.ok((await search.locator('.watch-preview').boundingBox()).height < 360);
    const reader = page.getByRole('dialog', { name: 'Read preview' });
    const book = search.locator('.watch-read').last();
    await book.click();
    await reader.getByText('All three passed.', {exact:true}).waitFor();
    assert.equal(await reader.getByRole('link', {name:'Show in thread'}).getAttribute('href'), '/t/t1?m=fresh&from=board');
    await page.keyboard.press('ArrowLeft');
    await reader.getByText(/finish in 30 ms/).waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await search.locator('.board-line').first().press('Space');
    await reader.waitFor();
    await button('Close reader').click();
    await reader.waitFor({ state: 'detached' });
    assert.deepEqual(reads, [1], 'the reader uses the five messages already loaded');
    assert.deepEqual(writes, []);
    const arrivals = page.locator('.watch-arrivals');
    assert.equal(await arrivals.count(), 0, 'the expanded thread already shows new output');
    const arrival = (i, body) => {
      const message = { ...messages[i][0], id: 'arrived-' + i, created_at: ago(0), body };
      return { message, thread: { ...threads[i], preview: body, preview_sender: 'agent', last_activity_at: message.created_at, unread_count: 1 } };
    };
    const offscreen = arrival(17, 'Exported the remaining 210 products.');
    const devices = arrival(2, 'Device tests passed.');
    const removed = arrival(4, 'Temporary update');
    await emit('message.created', offscreen);
    await emit('message.created', devices);
    await emit('message.created', devices);
    await emit('message.created', removed);
    await emit('message.deleted', { message_id: removed.message.id, thread: threads[4] });
    await button('Updates in 2 threads. Jump to iOS notifications').waitFor();
    assert.equal(await rows.nth(2).locator('.watch-update').innerText(), devices.message.body);
    assert.equal(await rows.locator('.watch-main').count(), 18);
    if (name === 'phone') {
      await page.setViewportSize({width:320, height});
      await capture('new-small');
      assert.ok(await page.locator('.topbar-title .sub').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
        'keep both counts legible on a narrow phone');
      await page.setViewportSize({width, height});
    }
    await capture('new');
    await arrivals.click();
    await emit('message.created', devices);
    await button('Updates in 1 thread. Jump to Catalog export').click();
    await page.waitForFunction(() => document.activeElement?.matches('#watch-toggle-t17') &&
      document.activeElement.getBoundingClientRect().bottom <= innerHeight);
    assert.equal(await arrivals.count(), 0);
    assert.equal(await search.locator('.watch-preview').count(), 1);
    assert.equal(await rows.last().locator('.unread-count').innerText(), '1');
    assert.deepEqual(reads, [1], 'jumping never requests messages');
    assert.deepEqual(writes, []);
    await capture('arrived');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await book.click();
    await reader.getByText('All three passed.', {exact:true}).waitFor();
    await emit('message.deleted', { message_id: 'fresh', thread: threads[1] });
    await reader.waitFor({ state:'detached' });
    await search.getByText(/Title matches now/).waitFor({ state: 'detached' });
    mode = 'failed';
    await button('Preview iOS notifications').click();
    assert.equal(await search.locator('.watch-preview').count(), 0);
    const retry = page.locator('.board-retry');
    await retry.waitFor();
    await capture('retry');
    mode = 'ok';
    await retry.click();
    await retry.waitFor({ state: 'detached' });
    await button('Choose threads').click();
    assert.ok(await button('Clear').isDisabled());
    const chooser = page.getByRole('dialog');
    await chooser.getByText('Search ranking').click();
    const field = chooser.getByRole('searchbox');
    await field.fill('mobile');
    await chooser.getByText(/Longer battery/).click();
    await capture('select');
    await button('Save watchlist').click();
    await page.waitForFunction(() => document.querySelectorAll('.watch-row').length === 2);
    assert.deepEqual(await rows.locator('.watch-title strong').allTextContents(), [threads[1].title, threads[6].title]);
    active = threads.slice(0, 5);
    await page.reload();
    await rows.nth(1).getByText(/Power usage/).waitFor();
    await capture('pair');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      await capture('narrow');
      assert.ok((await rows.nth(1).boundingBox()).width >= 300);
      await page.setViewportSize({ width, height });
    }
    assert.deepEqual(writes, []);
    await rows.nth(1).locator('.watch-toggle').click();
    const latest = rows.nth(1).locator('.board-line');
    await latest.press('Space');
    await reader.waitFor();
    await reader.getByRole('link', {name:'Show in thread'}).click();
    await page.locator('#message-m6-0').waitFor();
    assert.ok(page.url().endsWith('/t/t6?m=m6-0&from=board'));
    await button('Back').click();
    await rows.nth(1).waitFor();
    await page.waitForSelector('.board-line:focus');
    assert.ok(await latest.evaluate(el => el === document.activeElement));
    await latest.click();
    await page.locator('#message-m6-0').waitFor();
    assert.ok(page.url().endsWith('/t/t6?m=m6-0&from=board'));
    await button('Back').click();
    await page.waitForSelector('.board-line:focus');
    assert.ok(await latest.evaluate(el => el === document.activeElement));
    // The selected message can differ from the one that opened the reader.
    await rows.first().locator('.watch-toggle').click();
    await rows.first().locator('.board-line').last().press('Space');
    await reader.waitFor();
    await page.keyboard.press('ArrowLeft');
    const show = reader.getByRole('link', {name:'Show in thread'});
    const target = await show.getAttribute('href');
    assert.equal(target, '/t/t1?m=m1-3&from=board');
    assert.deepEqual(writes, [], 'paging through a preview keeps unread messages');
    const receipt = page.waitForResponse(r => r.url().endsWith('/threads/t1/read'));
    await show.click();
    await page.locator('#message-m1-3').waitFor();
    await receipt;
    await button('Back').click();
    const returned = await page.waitForSelector('.board-line:focus');
    assert.equal(await returned.getAttribute('href'), target);
    const rect = await returned.boundingBox();
    assert.ok(rect.y >= 48 && rect.y + rect.height <= height);
    assert.deepEqual(writes.splice(0), ['/threads/t1/read'], 'only opening the thread marks it read');
    await capture('returned');
    await button('Choose threads').click();
    await button('Use suggested').click();
    await page.locator('.watch-link[href*="q=decision"]').click();
    await page.locator('.question.highlight').waitFor();
    assert.deepEqual(writes, []);
    await button('Back').click();
    await page.locator('.watch-link[href*="q=decision"]').waitFor();
    await page.evaluate(() => localStorage.setItem('fc.board.u1', '["t6"]'));
    owner = { ...user, id: 'u2' };
    await page.reload();
    await page.locator('.watch-link[href*="q=decision"]').waitFor();
    assert.equal(await rows.getByText(/Power usage/).count(), 0);
    await button('Answer in Checkout redesign').click();
    await page.getByRole('radio', { name:'Yes' }).click();
    await page.locator('.board-line').last().waitFor();
    await capture('answer');
    await emit('message.created', arrival(3, 'Shortcuts documented.'));
    await arrivals.click();
    assert.equal(await page.getByRole('radio', { name:'Yes' }).getAttribute('aria-checked'), 'true');
    assert.deepEqual(writes, [], 'jumping keeps a pending answer private');
    // A second question while composing must not move Yes onto a different prompt.
    const following = { ...pending, id:'follow-up', prompt:'Should we add a coupon field?' };
    await emit('question.created', { question:following, thread:{...threads[0], pending_questions:2} });
    await page.locator('.watch-link[href*="q=decision"]').waitFor();
    await button('Send · Yes').click();
    await page.locator('.watch-preview .q-prompt').filter({ hasText:following.prompt }).waitFor();
    assert.equal(await page.getByRole('radio', { name:'Yes' }).getAttribute('aria-checked'), 'false');
    await page.getByText('Answer sent', {exact:true}).waitFor();
    assert.deepEqual(writes, ['/questions/decision/answer']);
    assert.equal(page.url(), base + '/board');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS compact watchlist, lazy previews, inline answers, in-flight changes, retry, device selection and reading without acknowledgements');
} finally {
  await browser.close();
  await server.close();
}
