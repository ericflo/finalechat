#!/usr/bin/env node
// The inbox in Chromium, phone and desktop, against mocked APIs: a row is
// its title, its summary and one line for what is new (the live status does
// not replace the summary), rows carry no initials, the view chips filter,
// the order holds while the list is in use even as threads post, and a
// thread whose session is running says so (with the agent it relays to).
//
//   FINALECHAT_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/test-inbox-browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inbox';
await mkdir(shots, { recursive: true });

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const thread = (id, title, over = {}) => ({
  id, external_id: `demo:${id}`, title, agent: 'eagent', meta: {}, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(1), last_read_at: ago(0),
  archived_at: null, muted: false, preview: '', preview_sender: 'agent', unread_count: 0, pending_questions: 0, description: '', summary: '', title_pinned: false, description_pinned: false, activity: null, ...over,
});
const describe = (text) => ({ description: text, summary: text });
const makeThreads = () => [
  thread('a', 'Checkout race fix', { ...describe('Cart totals raced with coupon updates. Fix is in; the suite is running.'), last_activity_at: ago(1), preview: 'Running the suite now.',
    activity: { text: 'Running the test suite', kind: 'tool', at: ago(0.1), since: ago(12.2), expires_at: new Date(Date.now() + 600000).toISOString() } }),
  thread('b', 'Release 1.2', { ...describe('Shipping 1.2 to production. Staging is green; waiting on approval.'), last_activity_at: ago(5), pending_questions: 1, preview: 'Promote to production?', preview_sender: 'question' }),
  thread('c', 'Docs site search', { ...describe('Search for the docs site, built on the static index. Indexing is done.'), last_activity_at: ago(10), last_read_at: ago(30), unread_count: 2, preview: 'Indexed 412 pages.' }),
  thread('d', 'Billing export', { last_activity_at: ago(20), preview: 'go ahead', preview_sender: 'user', preview_origin: 'session' }),
  thread('g', 'Search ranking', { ...describe('Claude Code is reworking the ranking weights; first pass is in review.'), last_activity_at: ago(30), preview: 'Check the tablet layout too.', preview_sender: 'user', preview_origin: 'token',
    meta: { relay: { name: 'claude', agent: 'claude', label: 'Claude Code · Opus', state: 'idle' } } }),
  thread('h', 'Flaky upload test', { ...describe('Codex chased a flaky upload test; it stopped after the fix landed.'), last_activity_at: ago(40),
    meta: { relay: { name: 'codex', agent: 'codex', label: 'Codex', state: 'working' } } }),
];
// Running now: the working thread, an idle one, one relaying to Claude Code,
// and an archived thread whose session has not finished winding down yet.
// The Codex thread's relay meta is stale: its session is not running.
const liveSessions = ['a', 'd', 'g', 'e'].map((id) => ({ thread_id: id, resource_id: 'r-' + id, connector_id: 'c1', label: 'Session ' + id, stop: { label: 'Stop session' } }));
const archived = [
  thread('e', 'Old migration', {
    ...describe('Moved the ledger tables. Finished in March.'),
    archived_at: ago(900),
    last_activity_at: ago(900),
    last_read_at: ago(910),
    unread_count: 2,
    pending_questions: 1,
    preview: 'Session stopped.',
    activity: { text: 'Cleaning up', kind: 'working', at: ago(0.1), since: ago(1), expires_at: new Date(Date.now() + 600000).toISOString() },
    meta: { relay: { name: 'claude', agent: 'claude', label: 'Claude Code · Opus', state: 'working' } },
  }),
];
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const question = { id: 'q1', thread_id: 'b', prompt: 'Promote to production?', options: [{ label: 'Ship it' }, { label: 'Hold' }], allow_freeform: true, multi_select: false, status: 'pending', answer: null, meta: {}, created_at: ago(5), answered_at: null, expires_at: new Date(Date.now() + 3600000).toISOString() };

const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1280, 900]]) {
    let threads = makeThreads();
    let lists = 0;
    const previewRequests = [];
    const reads = [];
    const bulkWrites = [];
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name === 'phone', deviceScaleFactor: 1, serviceWorkers: 'block' });
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.replace('/api/v1', '');
      const json = (v) => route.fulfill({ json: v, headers: { date: new Date().toUTCString() } });
      if (p === '/auth/status') return json({ authenticated: true, user, attachments_enabled: true, features: [], push_enabled: false, signup: 'open', version: 'test' });
      if (p === '/me') return json({ auth: 'session', user, counts: { pending_questions: 1, unread_threads: 1, attention: 2 }, features: [], push_enabled: false, attachments_enabled: true, version: 'test' });
      if (p === '/threads' && url.searchParams.has('q')) {
        assert.equal(url.searchParams.get('session_fields'), '1');
        const q = url.searchParams.get('q').toLowerCase();
        if (q === 'offline') return route.abort();
        const pool = url.searchParams.get('archived') ? archived : threads;
        if (q === 'late response') {
          await new Promise((resolve) => setTimeout(resolve, 600));
          return json({ threads: [thread('late', 'Late response')] });
        }
        return json({ threads: pool.filter(t => [t.title, t.description, t.preview, t.agent, t.external_id].some(v => v.toLowerCase().includes(q))) });
      }
      if (p === '/threads') {
        if (url.searchParams.get('archived')) return json({ threads: archived });
        lists++;
        return json({ threads });
      }
      if (p === '/threads/bulk') {
        const body = route.request().postDataJSON();
        bulkWrites.push(body);
        threads = threads.map(t => body.ids.includes(t.id) ? { ...t, archived_at: body.archived ? ago(0) : null } : t);
        return json({ threads: threads.filter(t => body.ids.includes(t.id)), deleted: [] });
      }
      if (p === '/threads/e') return json({ thread: archived[0] });
      if (p === '/threads/e/messages') return json({ messages: [], has_more: false });
      if (p === '/threads/e/read') return json({ thread: { ...archived[0], unread_count: 0 } });
      const routeThread = threads.find(t => p === '/threads/' + t.id || p.startsWith('/threads/' + t.id + '/'));
      if (routeThread) {
        const id = routeThread.id;
        if (p.endsWith('/read')) reads.push(id);
        if (p.endsWith('/messages') && url.searchParams.get('limit') === '5') previewRequests.push(id);
        const message = (i, sender, body) => ({ id: id + i, thread_id: id, body, sender, format: 'markdown', meta: {}, created_at: ago(10 - i * 2) });
        if (p.endsWith('/messages')) return json({ messages: id === 'a' ? [
          message(1, 'agent', 'I found a race when a coupon is applied twice. Both requests were updating the same total.'),
          message(2, 'user', 'Can we reproduce it in a test?'),
          message(3, 'agent', '**Yes.** The new checkout test caught it every time.'),
          message(4, 'agent', 'I added a lock around the update. Running the full suite now.'),
        ] : [message(1, 'agent', routeThread.preview)], has_more: false });
        if (p.endsWith('/questions')) return json({ questions: id === 'b' ? [question] : [] });
        if (p.endsWith('/read')) return json({ thread: { ...routeThread, unread_count: 0 } });
        if (p === '/threads/' + id) return json({ thread: routeThread });
      }
      if (p === '/counts') return json({ counts: { pending_questions: 1, unread_threads: 1, attention: 2 } });
      if (p === '/questions') return json({ questions: [question] });
      if (p === '/live-sessions') return json({ sessions: liveSessions });
      if (p === '/events') return new Promise(() => {}); // held open, like the real stream
      return json({ connectors: [], resources: [], artifacts: [], tokens: [], subscriptions: [] });
    });
    await page.addInitScript(() => { try { localStorage.setItem('fc.setup.dismissed', '1'); } catch {} });
    // Protect information density on a busy inbox using real row content
    // and the same pending decision across all three screen sizes.
    const initial = threads;
    threads = [...initial, ...Array.from({ length: 18 }, (_, i) => thread('build-' + i, 'Preview build ' + (527 - i), {
      preview: 'The preview is ready for review.', last_activity_at: ago(60 + i),
    }))];
    await page.goto(base + '/');
    await page.locator('.session-mark').first().waitFor();
    await page.locator('.q-free textarea').waitFor();
    const visibleRows = () => page.locator('.thread-row').evaluateAll(rows => rows.filter(row => {
      const rect = row.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    }).length);
    const count = await visibleRows();
    assert.ok(count >= ({ phone: 6, tablet: 17, desktop: 15 })[name], name + ' fits only ' + count + ' rows');
    await page.screenshot({ path: path.join(shots, name + '-busy.png'), animations: 'disabled' });
    await page.evaluate(() => localStorage.setItem('fc.inboxDensity', 'Compact'));
    await page.reload();
    await page.locator('.compact .session-mark').first().waitFor();
    await page.locator('.q-free textarea').waitFor();
    const compactCount = await visibleRows();
    console.log(name, 'full rows:', count, 'detailed,', compactCount, 'compact');
    assert.ok(compactCount >= count && compactCount >= ({ phone: 10, tablet: 18, desktop: 15 })[name]);
    for (const selector of ['.live-text', '.foot-time', '.thread-foot .asked', '.unread-count', '.foot-text.new', '.foot-text.outgoing']) {
      await page.locator('.compact ' + selector).first().waitFor();
    }
    assert.ok(await page.locator('.thread-entry').evaluateAll(entries => entries.every(entry => {
      const action = entry.querySelector('.thread-actions').getBoundingClientRect();
      const row = entry.querySelector('.thread-row').getBoundingClientRect();
      const updates = entry.querySelector('.thread-updates').getBoundingClientRect();
      return updates.right <= action.left && action.bottom <= row.bottom + 1 &&
        (!matchMedia('(pointer: coarse)').matches || (action.height >= 44 && row.height >= 44));
    })), 'compact actions overlap an update or the next row');
    await page.screenshot({ path: path.join(shots, name + '-compact.png'), animations: 'disabled' });
    await page.locator('.inbox-tools input').fill('coupon');
    await page.locator('.thread-summary mark').filter({ hasText: 'coupon' }).first().waitFor();
    await page.evaluate(() => localStorage.removeItem('fc.inboxDensity'));
    threads = initial;
    await page.reload();
    const rows = page.locator('.thread-row');
    // The offline snapshot still has all 24 rows until the new list arrives.
    await page.locator('.thread-list:not(.stale) .thread-row').first().waitFor();
    const titles = () => page.locator('.thread-row .thread-title').allTextContents();
    const row = (title) => rows.filter({ has: page.locator('.thread-title', { hasText: new RegExp('^' + title + '$') }) });

    // Questions first, then newest activity. No initials, and no agent name
    // when every thread has the same one.
    assert.deepEqual(await titles(), ['Release 1.2', 'Checkout race fix', 'Docs site search', 'Billing export', 'Search ranking', 'Flaky upload test']);
    assert.equal(await page.locator('.thread-row .avatar').count(), 0);
    assert.equal(await page.locator('.thread-row .thread-agent').count(), 0);
    assert.equal(await page.locator('.question .avatar').count(), 0);

    // A working agent's status sits under the summary, with how long.
    const working = row('Checkout race fix');
    assert.match(await working.getAttribute('class'), /\bworking\b/);
    assert.equal((await working.locator('.thread-summary').textContent()).trim(), 'Cart totals raced with coupon updates. Fix is in; the suite is running.');
    assert.equal((await working.locator('.live-text').textContent()).trim(), 'Running the test suite');
    assert.equal((await working.locator('.foot-time').textContent()).trim(), '12m');
    // A waiting question and an unread message each get the foot line.
    const needs = row('Release 1.2');
    assert.match(await needs.getAttribute('class'), /\bneeds-you\b/);
    assert.match(await needs.locator('.thread-foot').textContent(), /^Asked:\s*Promote to production\?/);
    const unread = row('Docs site search');
    assert.match(await unread.getAttribute('class'), /\bunread\b/);
    assert.match(await unread.locator('.thread-foot').textContent(), /Indexed 412 pages\./);
    assert.equal((await unread.locator('.unread-count').textContent()).trim(), '2');
    // With no summary yet, the latest message stands in for it.
    assert.match(await row('Billing export').locator('.thread-summary.is-preview').textContent(), /^You · go ahead/);
    assert.equal(await row('Search ranking').locator('.thread-foot').textContent(), 'Terminal · Check the tablet layout too.');
    // Running sessions are marked beside the time; a relay names its agent.
    await row('Billing export').locator('.session-mark').waitFor();
    assert.equal((await row('Billing export').locator('.session-mark').textContent()).trim(), 'Active');
    assert.equal((await row('Checkout race fix').locator('.session-mark').textContent()).trim(), 'Active');
    assert.equal((await row('Search ranking').locator('.session-mark').textContent()).trim(), 'Claude');
    assert.match(await row('Search ranking').locator('.session-mark').getAttribute('aria-label'), /relaying to Claude Code · Opus \(idle\)/);
    assert.equal(await row('Flaky upload test').locator('.session-mark').count(), 0, 'stale relay meta without a running session');
    assert.equal(await row('Release 1.2').locator('.session-mark').count(), 0);
    const questions = page.getByRole('button', { name: /Needs you/ });
    const answer = page.locator('.q-free textarea');
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'Dismiss must not steal focus');
    const card = await page.locator('.question').boundingBox();
    const tools = await page.locator('.inbox-tools').boundingBox();
    assert.ok(card.y + card.height <= tools.y, 'a single short question fits above the controls');
    await page.screenshot({ path: `${shots}/${name}-inbox.png` });

    // Folding makes room to browse without losing a half-written reply.
    await answer.fill('Wait for the smoke tests');
    await questions.click();
    assert.equal(await answer.isVisible(), false);
    assert.equal(await questions.getAttribute('aria-expanded'), 'false');
    await questions.click();
    assert.equal(await answer.inputValue(), 'Wait for the smoke tests');
    const shortcut = page.getByRole('button', { name: 'Go to thread search' });
    const done = page.getByRole('button', { name: 'Close thread search' });
    const threadFilter = page.getByRole('searchbox', { name: 'Search threads' });
    if (width < 760) {
      await shortcut.click();
      assert.ok(await threadFilter.evaluate(el => el === document.activeElement));
      assert.equal(await questions.getAttribute('aria-expanded'), 'false');
      await questions.getByText('Draft').waitFor();
      await threadFilter.fill('search');
      await page.getByText('2 matches · Includes archived').waitFor();
      await page.setViewportSize({ width, height: 455 });
      await page.screenshot({ path: `${shots}/${name}-quick-search.png` });
      assert.ok((await rows.first().boundingBox()).y < 380, 'question covers results on a short screen');
      await questions.click();
      await answer.waitFor();
      assert.equal(await threadFilter.inputValue(), 'search');
      assert.equal(await answer.inputValue(), 'Wait for the smoke tests');
      await page.setViewportSize({ width: 1024, height: 768 });
      await done.waitFor({ state: 'detached' });
      await answer.focus();
      await page.setViewportSize({ width, height });
      await done.waitFor();
      assert.ok(await answer.isVisible(), 'rotation hid an active answer');
      await done.click();
      assert.equal(await threadFilter.inputValue(), '');
      assert.equal(await questions.getAttribute('aria-expanded'), 'true');
      assert.equal(await answer.inputValue(), 'Wait for the smoke tests');
    } else {
      assert.equal(await shortcut.count(), 0);
      await threadFilter.fill('search');
      assert.ok(await answer.isVisible(), 'desktop search hid the question column');
      await threadFilter.press('Escape');
      await threadFilter.press('Escape');
    }
    await answer.fill('');

    if (name === 'phone') {
      await page.emulateMedia({ colorScheme: 'dark' });
      for (const w of [320, 360, 430, 540, 768, 960, width]) {
        await page.setViewportSize({ width: w, height });
        const visible = await page.locator('.view-chips').evaluate((bar) => {
          const bounds = bar.getBoundingClientRect();
          return bar.scrollWidth <= bar.clientWidth && [...bar.children].every((button) => {
            const r = button.getBoundingClientRect();
            // Gecko rounds grid edges independently, by up to 1/60 CSS pixel.
            return r.left >= bounds.left - 0.1 && r.right <= bounds.right + 0.1 && r.width >= 44 && button.scrollWidth <= button.clientWidth;
          });
        });
        assert.ok(visible, 'all filters fit at ' + w);
      }
      await questions.click();
      await page.screenshot({ path: `${shots}/phone-folded-dark.png` });
      await questions.click();
      await page.emulateMedia({ colorScheme: 'light' });
    }

    // The views.
    const chip = (label) => page.locator('.view-chip', { hasText: new RegExp('^' + label) });
    await chip('Working').click();
    assert.deepEqual(await titles(), ['Checkout race fix']);
    assert.equal((await chip('Active').locator('.n').textContent()).trim(), '3');
    await chip('Active').click();
    assert.deepEqual(await titles(), ['Checkout race fix', 'Billing export', 'Search ranking']);
    await page.screenshot({ path: `${shots}/${name}-inbox-active.png` });
    await chip('Unread').click();
    assert.deepEqual(await titles(), ['Release 1.2', 'Docs site search']);
    await chip('Archived').click();
    await row('Old migration').waitFor();
    assert.deepEqual(await titles(), ['Old migration']);
    assert.equal(new URL(page.url()).searchParams.get('view'), 'archived');
    // Archived rows stay quiet: no green Active/working dot, no unread pill, no colored left rail.
    const archivedRow = row('Old migration');
    assert.doesNotMatch(await archivedRow.getAttribute('class'), /\b(working|unread|needs-you)\b/);
    assert.equal(await archivedRow.locator('.session-mark').count(), 0);
    assert.equal(await archivedRow.locator('.live-dot').count(), 0);
    assert.equal(await archivedRow.locator('.unread-count').count(), 0);
    assert.equal(await archivedRow.locator('.thread-foot').count(), 0);
    // Opening an archived thread and going back via either the in-app Back
    // button or browser/Android Back returns to Archived, not All.
    await archivedRow.click();
    await page.waitForURL(base + '/t/e');
    await page.locator('.topbar-title').getByText('Old migration').waitFor();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.waitForURL(base + '/?view=archived');
    await row('Old migration').waitFor();
    assert.equal(await chip('Archived').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await titles(), ['Old migration']);
    await row('Old migration').click();
    await page.waitForURL(base + '/t/e');
    await page.locator('.topbar-title').getByText('Old migration').waitFor();
    await page.goBack();
    await page.waitForURL(base + '/?view=archived');
    await row('Old migration').waitFor();
    assert.equal(await chip('Archived').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await titles(), ['Old migration']);

    await chip('All').click();
    assert.equal(new URL(page.url()).search, '');
    assert.deepEqual(await titles(), ['Release 1.2', 'Checkout race fix', 'Docs site search', 'Billing export', 'Search ranking', 'Flaky upload test']);

    // Search narrows each view. Clearing it restores the view, while
    // All includes matches from the archive.
    const search = page.getByRole('searchbox');
    const clear = page.getByRole('button', { name: 'Clear search' });
    await page.keyboard.press('Control+k');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    await search.fill('search');
    await page.getByText('2 matches · Includes archived').waitFor();
    assert.deepEqual(await titles(), ['Docs site search', 'Search ranking']);
    assert.equal(await page.locator('.thread-title mark').count(), 2);
    await search.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true });
    assert.ok(await search.evaluate(el => el === document.activeElement));
    await search.press('ArrowDown');
    assert.ok(await rows.first().evaluate(el => el === document.activeElement));
    await page.keyboard.press('ArrowDown');
    assert.ok(await rows.nth(1).evaluate(el => el === document.activeElement));
    await page.screenshot({ path: path.join(shots, name + '-keyboard-results.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    assert.ok(await search.evaluate(el => el === document.activeElement));
    assert.equal(await search.inputValue(), 'search');
    await chip('Unread').click();
    assert.deepEqual(await titles(), ['Docs site search']);
    assert.equal(await chip('Unread').locator('.n').innerText(), '1');
    await page.screenshot({ path: `${shots}/${name}-search.png` });
    await page.getByRole('button', { name: 'Show all 2' }).click();
    assert.deepEqual(await titles(), ['Docs site search', 'Search ranking']);
    await search.fill('1.2');
    assert.deepEqual(await titles(), ['Release 1.2']);
    await search.fill('[');
    assert.deepEqual(await titles(), [], 'literal metacharacter');
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    await search.fill('migration');
    await page.getByText('1 match · Includes archived').waitFor();
    await search.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('.topbar-title').getByText('Old migration').waitFor();
    await page.getByRole('button', { name: 'Back' }).click();
    await row('Old migration').waitFor();
    await page.waitForFunction(() => document.activeElement === document.querySelector('.thread-row'));
    assert.equal(await search.inputValue(), 'migration');
    assert.equal(new URL(page.url()).search, '');
    // A mixed selection must not cause Undo to unarchive a pre-existing archive.
    await search.fill('demo:');
    await page.getByText('7 matches · Includes archived').waitFor();
    await page.getByRole('button', { name: 'Select threads' }).click();
    await search.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Space');
    assert.ok(await row('Old migration').getByRole('checkbox').isChecked());
    await page.screenshot({ path: path.join(shots, name + '-keyboard-selection.png'), animations: 'disabled' });
    await row('Billing export').click();
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Done selecting' }).click();
    await chip('Archived').click();
    assert.deepEqual(bulkWrites, [{ ids: ['d'], archived: true }, { ids: ['d'], archived: false }]);
    assert.deepEqual(await titles(), ['Old migration']);
    await clear.click();
    assert.equal(await chip('Archived').getAttribute('aria-pressed'), 'true');
    await chip('All').click();

    const started = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === 'late response');
    await search.fill('late response');
    await started;
    await search.fill('docs');
    await page.getByText('1 match · Includes archived').waitFor();
    await search.fill('offline');
    await page.getByText('0 matches · Only loaded threads').waitFor();
    await clear.click();
    assert.deepEqual(await titles(), ['Release 1.2', 'Checkout race fix', 'Docs site search', 'Billing export', 'Search ranking', 'Flaky upload test'], 'cancelled search never inserts stale rows');

    // The list was just used. A thread that posts now keeps its place, and
    // a thread new to the list goes on top.
    threads = threads.map((t) => (t.id === 'd' ? { ...t, last_activity_at: new Date().toISOString(), unread_count: 1, preview: 'Export finished.', preview_sender: 'agent' } : t));
    threads.push(thread('f', 'Invoice template', { ...describe('New invoice template for EU customers. Just started.'), last_activity_at: new Date().toISOString() }));
    const before = lists;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await row('Invoice template').waitFor();
    assert.ok(lists > before, 'the inbox reloaded');
    await row('Billing export').locator('.unread-count').waitFor();
    assert.deepEqual(await titles(), ['Invoice template', 'Release 1.2', 'Checkout race fix', 'Docs site search', 'Billing export', 'Search ranking', 'Flaky upload test']);

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow');
    await page.screenshot({ path: `${shots}/${name}-inbox-held.png` });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await row('Checkout race fix').click();
    await page.locator('#message-a4').waitFor();
    const nav = page.getByRole('navigation', { name: 'Thread list' });
    if (width < 960) {
      assert.equal(await nav.count(), 0);
      const show = page.getByRole('button', { name: 'Show thread list' });
      if (name === 'tablet') {
        const input = page.locator('.composer textarea');
        const draft = 'Did the test cover both checkout requests?';
        await input.fill(draft);
        await show.click();
        const divider = nav.getByRole('separator', { name: 'Thread list width' });
        await divider.waitFor();
        await page.screenshot({ path: path.join(shots, 'tablet-docked.png'), animations: 'disabled' });
        await divider.press('Home');
        assert.equal(await nav.evaluate(el => el.offsetWidth), 256);
        await nav.getByRole('link', { name: /Release 1.2/ }).click();
        await page.locator('.messages [data-question-id=q1]').waitFor();
        await page.screenshot({ path: path.join(shots, 'tablet-docked-question.png'), animations: 'disabled' });
        await nav.getByRole('link', { name: /Checkout race fix/ }).click();
        await page.locator('#message-a4').waitFor();
        assert.equal(await input.inputValue(), draft);
        await page.setViewportSize({ width: 760, height });
        await divider.press('End');
        assert.ok(await page.locator('.thread-page').evaluate(el => el.clientWidth >= 456));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const size = await nav.evaluate(el => el.offsetWidth);
        assert.equal(await page.evaluate(() => localStorage.getItem('fc.tablet-thread-list-width')), String(size));
        await page.setViewportSize({ width: 1180, height: 820 });
        await page.waitForFunction(() => document.querySelector('.thread-sidebar:not([data-tablet])'));
        assert.equal(await nav.evaluate(el => el.offsetWidth), 354);
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => document.querySelector('.thread-sidebar[data-tablet]'));
        assert.equal(await nav.evaluate(el => el.offsetWidth), size);
        await page.reload();
        await page.locator('#message-a4').waitFor();
        await nav.waitFor();
        assert.equal(await input.inputValue(), draft);
        await nav.getByRole('button', { name: 'Hide thread list' }).click();
        await show.waitFor();
        await input.fill('');
      } else assert.equal(await show.count(), 0);
    } else {
      const filter = nav.getByRole('searchbox');
      const input = page.locator('.composer textarea');
      const current = nav.locator('[aria-current]');
      const shot = async (kind) => {
        const file = `${shots}/${kind}.png`;
        await page.screenshot({ path: file, animations: 'disabled' });
        console.log(file);
      };
      await nav.waitFor();
      assert.match(await current.textContent(), /Checkout race fix/);
      assert.equal(await nav.locator('.sidebar-row').count(), 7);
      await shot('desktop-conversation');
      // Change the existing density setting as another tab would. Keep
      // actionable updates, drafts and search hits on their own line.
      const density = compact => page.evaluate(compact => {
        const key = 'fc.inboxDensity';
        if (compact) localStorage.setItem(key, 'Compact');
        else localStorage.removeItem(key);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
      }, compact);
      const quiet = nav.locator('a[href="/t/h"]');
      const rowHeight = el => el.getBoundingClientRect().height;
      const fullHeight = await quiet.evaluate(rowHeight);
      await density(true);
      await nav.locator('.sidebar-list[data-compact]').waitFor();
      assert.ok(await quiet.evaluate(rowHeight) < fullHeight);
      assert.ok(await nav.locator('.needs-you').first().evaluate(rowHeight) > await quiet.evaluate(rowHeight));
      assert.ok(await nav.locator('.unread').first().evaluate(rowHeight) > await quiet.evaluate(rowHeight));
      assert.ok(await nav.locator('.sidebar-row').evaluateAll(rows => rows.every(row =>
        row.scrollWidth <= row.clientWidth + 1 && row.clientHeight >= 30 &&
        row.querySelector('time').getBoundingClientRect().right <= row.getBoundingClientRect().right)));
      await shot('desktop-compact-sidebar');
      const divider = nav.getByRole('separator', { name: 'Thread list width' });
      const sidebarWidth = () => nav.evaluate(el => el.offsetWidth);
      const automatic = await sidebarWidth();
      const drag = async (delta, cancel = false) => {
        const { x, y, width, height } = await divider.boundingBox();
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.down();
        await page.mouse.move(x + width / 2 + delta, y + height / 2, { steps: 6 });
        if (cancel) await page.keyboard.press('Escape');
        await page.mouse.up();
      };
      await drag(120);
      assert.equal(await sidebarWidth(), automatic + 120);
      assert.equal(await divider.getAttribute('aria-valuenow'), String(automatic + 120));
      await drag(-90, true);
      assert.equal(await sidebarWidth(), automatic + 120, 'Escape cancels the drag');
      await shot('desktop-wide-sidebar');
      await input.fill('What happens if both requests succeed?');
      const docs = nav.locator('a[href="/t/c"]');
      const preview = page.locator('.sidebar-preview');
      assert.deepEqual(previewRequests, [], 'normal navigation does not fetch previews');
      await docs.hover();
      await page.mouse.down();
      await preview.locator('.preview-tail').getByText('Indexed 412 pages.').waitFor();
      await preview.getByText('2 unread').waitFor();
      await shot('desktop-preview-unread');
      await page.mouse.up();
      await preview.waitFor({ state: 'detached' });
      assert.equal(new URL(page.url()).pathname, '/t/a');
      assert.equal(await docs.locator('.unread-count').innerText(), '2');
      assert.deepEqual(previewRequests, ['c']);
      assert.ok(!reads.includes('c'));
      await docs.focus();
      await page.keyboard.down('Space');
      await preview.getByText('Docs site search').waitFor();
      await page.keyboard.press('ArrowDown');
      const selected = await page.evaluate(() => document.activeElement.querySelector('strong').innerText);
      assert.notEqual(selected, 'Docs site search');
      await preview.getByText(selected, { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await page.keyboard.up('Space');
      await preview.waitFor({ state: 'detached' });
      assert.equal(await input.inputValue(), 'What happens if both requests succeed?');
      await filter.fill('Release');
      assert.equal(await nav.locator('.sidebar-row').count(), 1);
      assert.equal(await nav.locator('.sidebar-list[data-compact]').count(), 0);
      await filter.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.locator('.messages [data-question-id=q1]').waitFor();
      assert.equal(new URL(page.url()).search, '?q=q1');
      assert.equal(await filter.inputValue(), 'Release');
      await filter.press('Escape');
      await nav.getByText('Draft ·').waitFor();
      await page.setViewportSize({ width: 960, height: 820 });
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('tablet-landscape-question');
      assert.ok(await sidebarWidth() < automatic + 120);
      assert.ok(await page.locator('.thread-page').evaluate(el => el.clientWidth >= 620));
      assert.ok(await nav.locator('a[href="/t/a"]').evaluate(rowHeight) > await quiet.evaluate(rowHeight));
      await density(false);
      await nav.locator('.sidebar-list[data-compact]').waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await nav.getByRole('link', { name: /Checkout race fix/ }).click();
      await page.locator('#message-a4').waitFor();
      assert.equal(await input.inputValue(), 'What happens if both requests succeed?');
      await page.setViewportSize({ width: 820, height: 1180 });
      await nav.waitFor({ state: 'detached' });
      assert.equal(await input.inputValue(), 'What happens if both requests succeed?');
      await page.setViewportSize({ width, height });
      await nav.getByRole('button', { name: 'Hide thread list' }).click();
      await nav.waitFor({ state: 'detached' });
      await page.reload();
      await page.locator('#message-a4').waitFor();
      assert.equal(await nav.count(), 0);
      await page.getByRole('button', { name: 'Show thread list' }).click();
      await nav.waitFor();
      assert.equal(await sidebarWidth(), automatic + 120, 'restore the requested width after rotation, collapse and reload');
      await divider.press('Home');
      assert.equal(await sidebarWidth(), 288);
      await divider.press('ArrowRight');
      assert.equal(await sidebarWidth(), 300);
      await divider.dblclick();
      assert.equal(await sidebarWidth(), automatic);
      assert.equal(await page.evaluate(() => localStorage.getItem('fc.thread-list-width')), null);
      assert.equal(await input.inputValue(), 'What happens if both requests succeed?');
      await shot('desktop-draft-dark');
    }
    // A live relay, star, agent, mute, time, menu and unread count once
    // squeezed the subject to a single letter on a small phone.
    const subject = 'Shopping cart checkout and coupon updates';
    threads = makeThreads().map(t => t.id === 'a' ? {
      ...t, title: subject, starred: true, muted: true, unread_count: 109,
      meta: { relay: { name: 'antigravity', agent: 'antigravity', label: 'Antigravity', state: 'working' } },
    } : t.id === 'g' ? {
      ...t, title: 'Search ranking and indexing for the developer documentation',
      agent: 'Claude Code', starred: true, muted: true, unread_count: 18,
    } : t.id === 'h' ? {
      ...t, title: 'تحسين عرض الصور على شاشات الهواتف', agent: 'Codex',
    } : t);
    await page.setViewportSize({ width, height });
    await page.goto(base + '/');
    const busy = row(subject);
    await busy.locator('.session-mark').waitFor();
    await busy.scrollIntoViewIfNeeded();
    const checkTitle = async min => {
      const label = busy.locator('.thread-title');
      assert.ok((await label.boundingBox()).width >= min, 'thread status crowded out the title');
      assert.ok(await busy.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.equal(await label.getAttribute('title'), subject);
      assert.equal(await busy.locator('.unread-count').textContent(), '99+');
      assert.equal(await busy.locator('.session-mark').textContent(), 'Antigravity');
    };
    await checkTitle(190);
    await page.screenshot({ path: `${shots}/${name}-titles.png`, animations: 'disabled' });
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      await checkTitle(135);
      await page.getByRole('button', { name: 'Select threads' }).click();
      await busy.locator('input[type="checkbox"]').waitFor();
      await checkTitle(120);
      await busy.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/small-select.png`, animations: 'disabled' });
    }
    // Replies, answers and archived work are reachable without scanning
    // the full inbox. A single visible reply doesn't need a second label.
    await page.setViewportSize({ width, height });
    await page.goto(base + '/');
    const drafts = page.locator('.drafts-link');
    const picker = page.getByRole('dialog', { name: 'Drafts', exact: true });
    const replyBox = page.locator('.composer textarea');
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await row(subject).click();
    await replyBox.fill('Include the coupon case in the regression report.');
    await back.click();
    await row(subject).locator('.thread-draft').waitFor();
    assert.equal(await drafts.count(), 0);
    await answer.fill('Wait for the smoke tests');
    await chip('Archived').click();
    await row('Old migration').click();
    await replyBox.fill('Keep the ledger summary for next quarter.');
    await back.click();
    await chip('All').click();
    await drafts.waitFor();
    assert.match(await drafts.innerText(), /3 drafts/);
    await drafts.click();
    await picker.waitFor();
    assert.equal(await picker.getByRole('link').count(), 3);
    await page.screenshot({path: path.join(shots, name + '-drafts.png'), animations: 'disabled'});
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });
    await drafts.click();
    await picker.getByRole('link', { name: /Old migration.*Archived/ }).click();
    assert.equal(await replyBox.inputValue(), 'Keep the ledger summary for next quarter.');
    await replyBox.fill('');
    await back.click();
    await drafts.waitFor();
    assert.match(await drafts.innerText(), /2 drafts/);
    await drafts.click();
    await picker.getByRole('link', { name: /Wait for the smoke tests/ }).click();
    await page.locator('.messages [data-question-id=q1]').waitFor();
    assert.equal(new URL(page.url()).search, '?q=q1');
    assert.equal(await answer.inputValue(), 'Wait for the smoke tests');
    // A new browser visit doesn't include the archived thread in the
    // cached inbox. Restore only the title of the thread with a draft.
    await back.click();
    await row(subject).click();
    await replyBox.fill('');
    await back.click();
    await chip('Archived').click();
    await row('Old migration').click();
    await replyBox.fill('Save the ledger export for March.');
    await back.click();
    await chip('All').click();
    const archiveRequests = [];
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.pathname === '/api/v1/threads' && url.searchParams.get('archived')) archiveRequests.push(req.url());
    });
    await page.reload();
    await drafts.waitFor();
    assert.equal(await drafts.getAttribute('href'), '/t/e');
    assert.match(await drafts.innerText(), /Archived/);
    await page.screenshot({ path: path.join(shots, name + '-restored-archive.png'), animations: 'disabled' });
    assert.deepEqual(archiveRequests, []);
    await drafts.click();
    assert.equal(await replyBox.inputValue(), 'Save the ledger export for March.');
    await replyBox.fill('');
    await back.click();
    await rows.first().waitFor();
    assert.equal(await drafts.count(), 0);
    // Session fields can match immediately in the loaded threads, even
    // when the server only searches older fields.
    threads = makeThreads();
    threads[0].meta = { project: '/home/lee/dev/marketplace', cwd: '/home/lee/dev/marketplace/services' };
    threads[1].meta = { branch: 'release/marketplace-1.2' };
    threads[2].meta = { host: 'marketplace-docs' };
    threads[3].meta = { cwd: '/Users/emma/development/staging/marketplace/export' };
    threads[4].meta = { relay: { model: 'marketplace' } };
    await page.goto(base + '/');
    await search.fill('marketplace');
    await page.getByText('4 matches · Includes archived').waitFor();
    assert.deepEqual(await rows.locator('.session-field-label').allTextContents(), ['Branch', 'Project', 'Host', 'Folder']);
    assert.equal(await rows.locator('.thread-match mark').count(), 4);
    await row('Checkout race fix').locator('.live-text').waitFor();
    if (name === 'phone') assert.match(await row('Billing export').locator('.thread-match').innerText(), /…\/staging\/marketplace/);
    await page.screenshot({ path: path.join(shots, name + '-project.png'), animations: 'disabled' });
    // A snapshot of recent folder names appears only on an empty search.
    // A refresh should not move shortcuts during a gesture.
    threads[1].meta.project = '/Users/lee/dev/atlas';
    threads[2].meta.cwd = '/Users/lee/dev/finalechat';
    threads[3].meta.project = '/Users/lee/dev/atlas';
    threads[4].meta.cwd = '/Users/lee/dev/epsilon';
    threads[5].meta.project = '/Users/lee/dev/console';
    threads[4].title = threads[5].title = 'Check CI';
    await page.goto(base + '/');
    await rows.first().waitFor();
    // Repeated subjects have a clue even on narrow screens. The wide inbox
    // keeps previews aligned, including for rows with unique subjects.
    const labels = row('Check CI').locator('.session-hint:visible');
    await labels.first().waitFor();
    assert.deepEqual(await labels.allTextContents(), ['epsilon', 'console']);
    assert.equal(await row('Billing export').locator('.session-hint').isVisible(), name !== 'phone');
    if (name === 'desktop') {
      const left = await rows.locator('.thread-updates').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().x)));
      assert.equal(new Set(left).size, 1);
    }
    const shortcuts = page.getByRole('group', { name: 'Search recent projects' });
    const firstProject = shortcuts.getByRole('button', { name: 'Filter by project marketplace' });
    assert.equal(await shortcuts.count(), 0);
    await search.focus();
    await firstProject.waitFor();
    assert.deepEqual(await shortcuts.locator('bdi').allTextContents(), ['marketplace', 'atlas', 'finalechat', 'epsilon', 'console']);
    await page.screenshot({ path: path.join(shots, name + '-projects.png'), animations: 'disabled' });
    if (name === 'phone') {
      const more = shortcuts.getByRole('button', { name: 'More projects' });
      const start = shortcuts.getByRole('button', { name: 'First projects' });
      await more.tap();
      await start.waitFor();
      await page.screenshot({ path: path.join(shots, 'phone-projects-end.png'), animations: 'disabled' });
      await start.tap();
      await more.waitFor();
      await page.setViewportSize({ width: 820, height: 390 });
      await more.waitFor({ state: 'hidden' });
      await page.setViewportSize({ width, height });
      await more.waitFor();
    }
    threads[5].last_activity_at = ago(0);
    await page.evaluate(async () => (await import('/src/lib/store.ts')).loadInbox());
    assert.equal(await shortcuts.locator('bdi').first().textContent(), 'marketplace');
    await search.focus();
    await search.press('Tab');
    assert.ok(await shortcuts.getByRole('button').first().evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await search.evaluate(el => el === document.activeElement));
    if (name === 'phone') await firstProject.tap();
    else await firstProject.press('Enter');
    await shortcuts.waitFor({ state: 'detached' });
    const clearProject = page.getByRole('button', { name: 'Clear project marketplace' });
    await clearProject.waitFor();
    assert.equal(await search.inputValue(), '');
    assert.deepEqual(await titles(), ['Checkout race fix']);
    await search.fill('coupon');
    await row('Checkout race fix').locator('mark').first().waitFor();
    await row('Checkout race fix').click();
    await page.locator('#message-a4').waitFor();
    await back.click();
    await clearProject.waitFor();
    assert.equal(await search.inputValue(), 'coupon');
    assert.deepEqual(await titles(), ['Checkout race fix']);
    assert.equal(new URL(page.url()).search, '');
    await search.press('Escape');
    await clearProject.waitFor();
    await page.getByRole('button', { name: 'Include mentions' }).click();
    assert.equal(await search.inputValue(), 'marketplace');
    await clearProject.waitFor({ state: 'detached' });
    await page.getByText('4 matches · Includes archived').waitFor();
    await search.press('Escape');
    await search.press('Escape');
    assert.equal(await shortcuts.count(), 0);
    // A project filter uses the session's folder, ignoring unrelated
    // previews, branch names and the current subdirectory.
    await page.goto(base + '/t/a');
    await page.locator('#message-a4').waitFor();
    if (name === 'phone') await page.keyboard.press('Alt+ArrowDown');
    if (name === 'tablet') await page.getByRole('button', { name: 'Show thread list' }).click();
    const switcher = name === 'phone' ? page.getByRole('dialog', { name: 'Switch threads' }) : nav;
    const projectButton = switcher.getByRole('button', { name: 'Filter by project' });
    const sameTitle = switcher.locator('.sidebar-row').filter({ hasText: 'Check CI' });
    await sameTitle.last().waitFor();
    assert.deepEqual((await sameTitle.locator('.session-hint:visible').allTextContents()).sort(), ['console', 'epsilon']);
    await projectButton.press('Enter');
    const findProject = switcher.getByRole('searchbox', { name: 'Find project' });
    assert.ok(await findProject.evaluate(el => document.activeElement === el));
    await page.screenshot({ path: path.join(shots, name + '-pick-project.png'), animations: 'disabled' });
    await findProject.fill('MARKET');
    await findProject.press('ArrowDown');
    await page.keyboard.press('Enter');
    const scoped = switcher.getByRole('searchbox', { name: 'Filter threads' });
    await scoped.waitFor();
    assert.deepEqual(await switcher.locator('.sidebar-row strong').allTextContents(), ['Checkout race fix']);
    await switcher.getByRole('button', { name: 'Change project from marketplace' }).click();
    const atlas = switcher.locator('.project-filter button').filter({ hasText: 'atlas' });
    if (name === 'phone') await atlas.tap();
    else await atlas.click();
    assert.equal(await switcher.locator('.sidebar-row').count(), 2);
    await page.screenshot({ path: path.join(shots, name + '-project-threads.png'), animations: 'disabled' });
    await scoped.fill('Release');
    assert.deepEqual(await switcher.locator('.sidebar-row strong').allTextContents(), ['Release 1.2']);
    await scoped.press('Escape');
    assert.equal(await switcher.locator('.sidebar-row').count(), 2);
    await scoped.press('Escape');
    await projectButton.waitFor();
    assert.equal(new URL(page.url()).pathname, '/t/a');
    // Hits near the end of a clamped title, summary or preview should
    // remain visible, even when a live status takes the usual preview slot.
    threads = makeThreads();
    Object.assign(threads[0], { preview: 'We verified the fix on staging before trying it on the production cluster.', unread_count: 1 });
    Object.assign(threads[1], { preview: 'Are we ready to sign off on the build in staging?', ...describe('Promoting the new release. The last checks are complete.') });
    Object.assign(threads[2], { preview: 'The beta docs now use updated screenshots of search and a link to the staging guide.' });
    Object.assign(threads[3], { title: 'Generate billing exports and reconcile weekly payment summaries for the trial accounts on staging', ...describe('First test export looks good.') });
    Object.assign(threads[4], describe('Testing how variations of the same query perform across multiple teams. The latest check ran twice against anonymized production data using our new ranking algorithm and the results now match staging.'));
    Object.assign(threads[5], { external_id: 'work:01a07a60-6dab-780a-bf4d-20ef15c0d7d7:01a07a60-6dab-780a-bf4d-20ef15c0d7d7:staging:04' });
    await page.goto(base + '/');
    await search.fill('staging');
    await page.getByText('6 matches · Includes archived').waitFor();
    await row('Checkout race fix').locator('.live-text').waitFor();
    for (const w of name === 'phone' ? [320, width] : [width]) {
      await page.setViewportSize({ width: w, height });
      const visible = await rows.evaluateAll(els => els.map(el => {
        const mark = el.querySelector('mark');
        if (!mark) return 'missing';
        const box = mark.closest('.thread-title,.thread-match,.thread-summary,.foot-text,.thread-agent').getBoundingClientRect();
        const rect = mark.getBoundingClientRect();
        return rect.bottom <= box.bottom + 2 && rect.left >= box.left - 1 && rect.right <= box.right + 1 ? mark.textContent : 'clipped';
      }));
      assert.deepEqual(visible, Array(6).fill('staging'), 'visible matches at ' + w);
      await page.screenshot({path: path.join(shots, w + '-matches.png'), fullPage: true, animations: 'disabled'});
    }
    // Give the sticky header every control, then leave the filters far
    // behind. Returning should preserve work and place Tab at the top.
    const connector = { id: 'dev', name: 'Development', provider: 'eagent', state: 'active', online: true, last_seen_at: ago(0) };
    const resource = { id: 'dev', label: 'Development', scope: 'project', descriptor: { actions: [{ operation: 'session.start' }] }, snapshot: { context: '/home/dev' } };
    await page.route('**/api/v1/connectors', route => route.fulfill({ json: { connectors: [connector] } }));
    await page.route('**/api/v1/connectors/dev', route => route.fulfill({ json: { connector, online: true, resources: [resource] } }));
    threads = [...makeThreads(), ...Array.from({ length: 30 }, (_, i) => thread('extra' + i, 'Build ' + (500 - i), { preview: 'Checks passed.', last_activity_at: ago(i + 60) }))];
    await page.emulateMedia({ colorScheme: name === 'tablet' ? 'dark' : 'light', reducedMotion: name === 'phone' ? 'reduce' : 'no-preference' });
    await page.goto(base + '/');
    await row('Build 500').waitFor();
    await page.locator('.topbar .new-session').waitFor();
    const summary = page.locator('.inbox-summary');
    assert.equal(await summary.getByText('2 unread').count(), 1);
    assert.equal(await chip('Unread').locator('.n').textContent(), '2');
    await answer.fill('Review the release notes before shipping.');
    for (const w of name === 'phone' ? [320, width] : [width]) {
      await page.setViewportSize({ width: w, height });
      const header = await page.locator('.topbar h1').evaluate(el => ({
        wordmark: el.querySelector('span').getBoundingClientRect().right,
        edge: el.getBoundingClientRect().right,
        client: el.clientWidth,
        width: el.scrollWidth,
      }));
      assert.ok(header.wordmark <= header.edge && header.width <= header.client, JSON.stringify(header));
      assert.ok(await summary.evaluate(el => el.firstChild.getBoundingClientRect().right <= el.getBoundingClientRect().right));
      await page.waitForFunction(() => {
        const field = document.querySelector('.q-free textarea');
        return field.scrollHeight <= field.clientHeight + 1;
      });
      await page.screenshot({ path: path.join(shots, w + '-header.png'), animations: 'disabled' });
      await page.evaluate(() => window.scrollTo(0, 850));
      const jump = page.getByRole('button', { name: 'Back to top' });
      await jump.waitFor();
      await page.screenshot({ path: path.join(shots, w + '-return.png'), animations: 'disabled' });
      if (name === 'desktop') await jump.press('Enter');
      else if (name === 'phone') await page.touchscreen.tap(45, 22);
      else await jump.click();
      await page.waitForFunction(() => window.scrollY === 0);
      assert.equal(await answer.inputValue(), 'Review the release notes before shipping.');
      await jump.waitFor({ state: 'detached' });
      await page.keyboard.press('Tab');
      assert.ok(await page.locator('.remote-chip').evaluate(el => el === document.activeElement));
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(`PASS inbox: title, summary and what is new on every row; views; running sessions marked; order held while in use; screenshots in ${shots}`);
} finally {
  await browser.close();
  await server.close();
}
