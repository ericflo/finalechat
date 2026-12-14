#!/usr/bin/env node
// Verify inbox, archive and search pagination with isolated short pages.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inbox-pages';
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
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const entries = ['Launch day', 'Billing dashboard', 'Launch checklist', 'Settings review', 'Launch notes', 'Launch rehearsal', 'Launch preview', 'Launch planning']
      .map((title, i) => thread(String(i), title, { last_activity_at: ago(20 * (i + 1)), archived_at: i > 3 ? ago(60) : null,
        preview: ['We’re ready for the rollout.', 'Charts are updated.', 'Confirm the release branch.', 'Keyboard navigation works.',
          'All tests passed.', 'The dress rehearsal is complete.', 'The preview is available.', 'The original plan is ready.'][i] }));
    let fail = false;
    let delay = false;
    const requests = [];
    let live = [];
    let failLookup = false;
    let failSessions = false;
    const lookups = [];
    let releaseLookup;
    const held = new Promise(resolve => { releaseLookup = resolve; });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: {}, features: [] });
      if (p === '/live-sessions' && failSessions) return json({ error: { message: 'Unavailable' } }, 503);
      if (p === '/live-sessions') return json({ sessions: live.map(thread_id => ({ thread_id, label: 'Active session' })) });
      if (p === '/threads/lookup') {
        assert.equal(route.request().method(), 'POST');
        const { ids } = route.request().postDataJSON();
        lookups.push(ids);
        if (failLookup) return json({ error: { message: 'Unavailable' } }, 503);
        await held;
        return json({ threads: entries.filter(t => ids.includes(t.id)) });
      }
      if (p === '/threads') {
        const archived = url.searchParams.has('archived');
        const q = url.searchParams.get('q') || '';
        const offset = Number(url.searchParams.get('cursor') || 0);
        requests.push({ archived, q, offset });
        if (fail) return json({ error: { message: 'Unavailable' } }, 503);
        if (delay && offset) {
          await new Promise(resolve => setTimeout(resolve, 650));
          return json({ threads: [thread('stale', 'Late response')] });
        }
        const found = entries.filter(t => !!t.archived_at === archived && t.title.includes(q));
        return json({ threads: found.slice(offset, offset + 2), next_cursor: found.length > offset + 2 ? String(offset + 2) : undefined });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], subscriptions: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const titles = () => page.locator('.thread-title').evaluateAll(els => els.map(el => el.textContent));
    await page.goto(base + '/');
    await button('Load older threads').click();
    await page.getByText('Settings review').waitFor();
    assert.deepEqual(await titles(), entries.slice(0, 4).map(t => t.title));
    await page.getByRole('button', { name: /^Unread/ }).click();
    await page.getByText('You’re all caught up').waitFor();
    await capture('unread-empty');
    await button('View all threads').click();
    fail = true;
    await page.getByRole('button', { name: /^Archived/ }).click();
    await page.getByText('Couldn’t load archived threads.').waitFor();
    fail = false;
    await button('Retry').click();
    await page.getByText('Launch notes').waitFor();
    await capture('archive');
    await page.getByRole('button', { name: /^All/ }).click();
    const search = page.getByPlaceholder('Search threads');
    const next = button('Load more matches');
    await search.fill('Launch');
    await next.waitFor();
    await capture('search');
    assert.deepEqual(await titles(), ['Launch day', 'Launch checklist', 'Launch notes', 'Launch rehearsal']);
    fail = true;
    await next.click();
    await page.getByText('Couldn’t load search results.').waitFor();
    assert.equal((await titles()).length, 4, 'keep loaded results when a page fails');
    await capture('retry');
    fail = false;
    await button('Retry').click();
    await page.getByText('6 matches · Includes archived').waitFor();
    assert.deepEqual(await titles(), entries.filter(t => t.title.includes('Launch')).map(t => t.title));
    assert.deepEqual(requests.filter(r => r.q === 'Launch' && !r.archived).map(r => r.offset), [0]);
    assert.deepEqual(requests.filter(r => r.q === 'Launch' && r.archived).map(r => r.offset), [0, 2, 2]);
    await capture('complete');
    await page.getByRole('button', { name: /^Unread/ }).click();
    await page.getByText('No matches in this filter').waitFor();
    await capture('filtered');
    await button('Show all 6').click();
    assert.equal(await search.inputValue(), 'Launch');
    await search.fill('');
    await page.getByRole('button', { name: /^Archived/ }).click();
    await button('Load older archived threads').click();
    await button('Load older archived threads').waitFor({ state: 'detached' });
    assert.deepEqual(await titles(), entries.slice(4).map(t => t.title), 'no duplicates from previous search');
    await page.getByRole('button', { name: /^All/ }).click();
    delay = true;
    await search.fill('Launch');
    await next.click();
    await button('Loading…').waitFor();
    await search.fill('Billing');
    await page.getByText('1 match · Includes archived').waitFor();
    await page.waitForTimeout(700);
    await search.fill('');
    assert.equal(await page.getByText('Late response').count(), 0);
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.deepEqual(lookups, []);
    // Two running sessions are past the first page. One more is archived.
    await page.evaluate(() => localStorage.clear());
    entries[2].meta = { branch: 'release/1.2', host: 'studio', project: '/work/atlas', cwd: '/work/atlas/scripts' };
    entries[3].meta = { branch: 'feature/desktop-controls', hostname: 'laptop', cwd: '/work/console', relay: { name: 'claude', state: 'idle' } };
    live = ['2', '3', '4'];
    failLookup = true;
    delay = false;
    failSessions = true;
    await page.goto(base + '/?view=live');
    const problem = page.getByText('Couldn’t check active sessions');
    const empty = page.getByText('No active sessions');
    await problem.waitFor();
    assert.equal(await empty.count(), 0);
    await capture('session-error');
    const failed = page.waitForResponse('**/threads/lookup');
    failSessions = false;
    await button('Try again').click();
    assert.equal((await failed).status(), 503);
    await button('Load older threads').waitFor();
    assert.deepEqual(lookups, [['2', '3', '4']]);
    await page.getByText('Some sessions couldn’t load').waitFor();
    await capture('session-partial');
    failLookup = false;
    const retried = page.waitForRequest('**/threads/lookup');
    await button('Try again').click();
    await retried;
    await page.getByRole('status', { name: 'Checking active sessions' }).waitFor();
    assert.equal(await empty.count(), 0);
    await capture('session-pending');
    // A newer event wins while the missing rows are still loading.
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('thread.updated', {
      data: JSON.stringify({ thread }),
    })), { ...entries[2], title: 'Verify launch checklist' });
    await page.getByText('Verify launch checklist').waitFor();
    releaseLookup();
    await page.getByText('Settings review').waitFor();
    assert.deepEqual(await titles(), ['Verify launch checklist', 'Settings review']);
    assert.equal(await button('Load older threads').count(), 0);
    const marks = page.locator('.session-mark');
    const locations = page.locator('.session-location');
    assert.deepEqual(await marks.allTextContents(), ['Connected', 'Claude · Idle']);
    assert.deepEqual(await locations.first().locator('bdi').allTextContents(), ['atlas', 'release/1.2', 'studio']);
    assert.deepEqual(await locations.last().locator('bdi').allTextContents(), ['console', 'feature/desktop-controls', 'laptop']);
    await capture('active');
    failSessions = true;
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshLive());
    await problem.waitFor();
    await page.getByText(/Last checked at/).waitFor();
    assert.deepEqual(await titles(), ['Verify launch checklist', 'Settings review']);
    assert.equal(await page.locator('.session-mark.last-seen').count(), 2);
    assert.equal(await page.locator('.session-dot').count(), 0);
    await capture('session-stale');
    failSessions = false;
    await button('Try again').click();
    await problem.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.session-dot').count(), 2);
    assert.equal(lookups.length, 2, 'known sessions were requested again');
    // The background lookup neither advances nor consumes page two.
    await page.getByRole('button', { name: /^All/ }).click();
    assert.equal(await locations.count(), 0);
    await button('Load older threads').click();
    await button('Load older threads').waitFor({ state: 'detached' });
    assert.deepEqual(requests.at(-1), { archived: false, q: '', offset: 2 });
    assert.deepEqual(await titles(), entries.slice(0, 4).map(t => t.title));
    await page.getByRole('button', { name: /^Active/ }).click();
    await page.getByRole('button', { name: /^Working/ }).click();
    await button('View active sessions').waitFor();
    await capture('sleeping');
    await button('View active sessions').click();
    await page.getByText('Settings review').waitFor();
    // New activity changes the badge in place. Opening the inbox again
    // after a pending question should prioritize it.
    const post = async thread => page.evaluate(thread => window.stream.dispatchEvent(
      new MessageEvent('thread.updated', { data: JSON.stringify({ thread }) })), thread);
    const activity = { kind: 'working', at: ago(0), since: ago(5), expires_at: ago(-1), text: 'Checking release files' };
    await post({ ...entries[2], activity });
    await post({ ...entries[3], activity: { ...activity, kind: 'waiting', text: 'Waiting for the test machine' } });
    await page.locator('[data-status="Waiting"]').waitFor();
    assert.deepEqual(await marks.allTextContents(), ['Working', 'Claude · Waiting']);
    await page.getByText('Waiting for the test machine').waitFor();
    assert.equal(await page.locator('.live-dot').count(), 1);
    await capture('activity');
    await post({ ...entries[3], pending_questions: 1, meta: { host: 'studio-'.repeat(18), project: '/work/' + '製品'.repeat(64), branch: 'release/'.repeat(35) } });
    await page.locator('[data-status="Needs you"]').waitFor();
    const widths = name === 'phone' ? [320, width] : [width];
    for (const w of widths) {
      await page.setViewportSize({ width: w, height });
      assert.ok(await locations.evaluateAll(rows => rows.every(el => el.scrollWidth <= el.clientWidth + 1)));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole('button', { name: /^All/ }).click();
    assert.equal((await titles())[0], 'Settings review');
    live = [];
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshLive());
    await page.getByRole('button', { name: /^Active/ }).click();
    await empty.waitFor();
    await capture('no-sessions');
    await button('View all threads').click();
    await page.getByText('Settings review').waitFor();
    assert.equal(await problem.count(), 0);
    // The local hit stays put when the older archive page arrives. Filtering
    // uses the starting folder and never admits sibling folders or mentions.
    for (const i of [0, 4, 5, 7]) entries[i].meta = { project: '/work/Launch' };
    entries[2].meta = { project: '/work/Launch-tools', cwd: '/work/Launch' };
    delay = false;
    requests.length = 0;
    await page.goto(base + '/');
    await page.getByText('Launch day').waitFor();
    const field = page.getByRole('searchbox', { name: 'Search threads' });
    await field.focus();
    await button('Filter by project Launch').click();
    await next.waitFor();
    assert.deepEqual(await titles(), ['Launch day', 'Launch notes', 'Launch rehearsal']);
    assert.equal(await page.locator('.thread-row .pill').count(), 2);
    await field.fill('planning');
    await next.click();
    await page.getByText('1 match · 1 archived').waitFor();
    assert.deepEqual(await titles(), ['Launch planning']);
    await field.press('Escape');
    await capture('project-archive');
    assert.deepEqual(await titles(), ['Launch day', 'Launch notes', 'Launch rehearsal', 'Launch planning']);
    await button('Include mentions').click();
    assert.equal(await field.inputValue(), 'Launch');
    assert.equal((await titles()).length, 6);
    assert.deepEqual(requests.filter(r => r.q).map(r => r.q), ['Launch', 'Launch', 'Launch']);
    // The quick row stays compact while a project beyond it remains
    // reachable by name on a phone and from the keyboard.
    await field.press('Escape');
    await field.blur();
    for (let i = 0; i < 8; i++) {
      await post(thread('tool-' + i, 'Review tool ' + i, {
        last_activity_at: ago(100 + i), meta: { project: '/dev/tool-' + i },
      }));
    }
    await page.getByText('Review tool 7').waitFor();
    await field.focus();
    const browse = button('Browse recent projects');
    const dialog = page.getByRole('dialog', { name: 'Choose a project' });
    const filter = dialog.getByRole('searchbox');
    assert.equal(await page.locator('.project-shortcuts bdi').count(), 6);
    assert.equal(await button('Filter by project tool-7').count(), 0);
    await browse.press('Enter');
    await filter.waitFor();
    assert.ok(await filter.evaluate(el => document.activeElement === el));
    await filter.fill('tool-7');
    await filter.press('Escape');
    assert.equal(await filter.inputValue(), '');
    await filter.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await browse.evaluate(el => document.activeElement === el));
    await browse.click();
    await capture('all-projects');
    if (name === 'phone') await page.setViewportSize({ width, height: 340 });
    await filter.fill('tool-7');
    await capture('find-project');
    await filter.press('ArrowDown');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await titles(), ['Review tool 7']);
    assert.ok(await field.evaluate(el => document.activeElement === el));
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS archive, search pagination, retries, ordering and cancellation');
} finally {
  await browser.close();
  await server.close();
}
