#!/usr/bin/env node
// Account-level stars in a paginated inbox, on a fresh device and in the sidebar.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-thread-stars';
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
    const entries = ['Release checklist', 'Search ranking', 'App icon sketches', 'Welcome page', 'Billing dashboard', 'Tablet layout', 'Design review']
      .map((title, i) => thread(String(i), title, { last_activity_at: ago(24 * (i + 1)), starred: i === 6, unread_count: i === 0 ? 2 : 0,
        preview: ['Ready to deploy.', 'The new weights are in review.', 'I made three versions of the icon.', 'All tests passed.',
          'Receipts now include the reference number.', 'The tablet layout is ready.', 'The new inbox keeps related conversations together.'][i] }));
    entries[0].meta = { branch: 'feature/marketplace' };
    entries[1].meta = { project: '/Users/dev/work/marketplace' };
    entries[4].meta = { model: 'marketplace-test' };
    let fail = false;
    let releaseSlow;
    const slow = new Promise(resolve => { releaseSlow = resolve; });
    const queries = [];
    const archive = [
      thread('8', 'Old prototype', { archived_at: ago(500), unread_count: 5, preview: 'Archived before the redesign.' }),
      thread('9', 'Prototype illustrations', { archived_at: ago(800), preview: 'First pass at the sketches.' }),
    ];
    let failSearch = true;
    const routeApp = async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 1 }, features: [] });
      if (p === '/live-sessions') return json({sessions: ['1', '6'].map(id => ({
        thread_id: id, resource_id: 'resource-'+id, connector_id:'host', label:'Session '+id,
      }))});
      if (p === '/threads') {
        if (url.searchParams.has('q')) {
          const q = url.searchParams.get('q');
          const archived = url.searchParams.has('archived');
          const cursor = url.searchParams.get('cursor');
          queries.push({ q, archived, cursor });
          if (q === 'slow') {
            await slow;
            return json({ threads: [thread('late', 'Stale result')] });
          }
          if (!archived || q !== 'prototype') return json({ threads: [] });
          if (failSearch) {
            failSearch = false;
            return json({ error: { code: 'busy', message: 'Try again.' } }, 503);
          }
          return json(cursor ? { threads: [archive[1]] } : { threads: [archive[0]], next_cursor: 'older' });
        }
        const starred = url.searchParams.has('starred');
        const start = Number(url.searchParams.get('cursor') || 0);
        const list = entries.filter(t => !starred || t.starred);
        const end = start + (starred ? 1 : 5);
        return json({ threads: list.slice(start, end), next_cursor: list.length > end ? String(end) : undefined });
      }
      const selected = [...entries, ...archive].find(t => p === '/threads/' + t.id);
      if (selected) {
        if (req.method() === 'PATCH') {
          if (fail) return json({ error: { message: 'Could not save this star.' } }, 503);
          Object.assign(selected, req.postDataJSON());
        }
        return json({ thread: selected });
      }
      if (p.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: '2', body: 'Which version should we refine?', sender: 'agent', format: 'text', created_at: ago(1), meta: {} }], has_more: false });
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    };
    await page.route('**/*', routeApp);
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const titles = () => page.locator('.thread-title').evaluateAll(els => els.map(el => el.textContent));
    await page.goto(base + '/');
    await page.getByText('Design review').waitFor();
    assert.equal((await titles())[0], 'Design review');
    const group = page.getByRole('button', { name: /^Starred 2/ });
    assert.equal(await page.locator('.starred-toggle').count(), 0, 'a lone star stays pinned without a heading');
    await button('Actions for App icon sketches').click();
    await capture('menu');
    await button('Star thread').click();
    await page.getByText('Thread starred').waitFor();
    assert.equal(await page.locator('.thread-row .thread-star').count(), 2);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot') || '{}').threads?.filter(t => t.starred).length === 2);
    await page.evaluate(() => localStorage.removeItem('fc.snapshot'));
    entries[2].unread_count = 3;
    entries[6].activity = { kind: 'working', text: 'Drawing the new layout', since: ago(2), at: ago(0), expires_at: ago(-5) };
    await page.reload();
    await page.getByText('Design review').waitFor();
    assert.deepEqual((await titles()).slice(0, 2), ['App icon sketches', 'Design review']);
    await capture('inbox');
    // Search, other filters and drafts still reach a folded favorite. The
    // normal list's keyboard navigation and bulk selection skip hidden rows.
    await group.click();
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    assert.match(await group.textContent(), /1 unread.*1 working/);
    await capture('folded');
    const search = page.getByRole('searchbox', { name: 'Search threads' });
    await search.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/t/0');
    await search.fill('icon sketches');
    await page.getByText('1 match · Includes archived').waitFor();
    assert.deepEqual(queries.map(q => q.q), ['icon sketches', 'icon sketches']);
    queries.length = 0; // The switcher starts with a local-only filter below.
    assert.deepEqual(await titles(), ['App icon sketches']);
    await search.press('Escape');
    await page.locator('.view-chip.unread').click();
    assert.deepEqual(await titles(), ['Release checklist', 'App icon sketches']);
    await page.locator('.view-chip.all').click();
    await group.waitFor();
    await button('Select threads').click();
    await button('Select all visible').click();
    assert.equal(await page.locator('.thread-row input:checked').count(), 4);
    await group.click();
    assert.equal(await page.locator('#inbox-starred input:checked').count(), 0);
    await page.getByRole('checkbox', { name: 'Select Design review' }).check();
    await group.click();
    await page.locator('.bulk-count').getByText('4 selected').waitFor();
    await button('Done selecting').click();
    await page.reload();
    await group.waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    await group.press('Enter');
    assert.equal((await titles()).length, 6);
    await button('Load older threads').click();
    await page.getByText('Tablet layout', { exact: true }).waitFor();
    assert.equal((await titles()).length, 7);
    await page.locator('.thread-row').filter({ hasText: 'App icon sketches' }).click();
    await page.locator('.thread-heading .thread-star').waitFor();
    const checkViews = async (box, label) => {
      const tabs = box.getByRole('group', {name:'Show threads'});
      const choices = tabs.locator('button');
      const visible = () => box.locator('.sidebar-line strong').allTextContents();
      const search = box.getByRole('searchbox');
      assert.ok(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth));
      await choices.filter({hasText:'Working'}).click();
      assert.deepEqual(await visible(), ['Design review']);
      await page.keyboard.press('ArrowRight');
      assert.deepEqual(await visible(), ['Design review', 'Search ranking']);
      assert.equal(await box.getByRole('img', {name:'Active session'}).count(), 2);
      await page.keyboard.press('ArrowDown');
      assert.ok(await box.locator('.sidebar-row:focus').count());
      await page.keyboard.press('Escape');
      assert.ok(await search.evaluate(el => el === document.activeElement));
      await search.fill('ranking');
      assert.deepEqual(await visible(), ['Search ranking']);
      await capture(label + '-active');
      await choices.filter({hasText:'Working'}).click();
      await box.getByText('No matches in this view').waitFor();
      await box.getByRole('button', {name:'Search all threads'}).click();
      assert.equal(await search.inputValue(), 'ranking');
      await search.press('Escape');
      await choices.filter({hasText:'Unread'}).click();
      assert.ok((await visible()).includes('Release checklist'));
      assert.ok(!(await visible()).includes('Design review'));
      await choices.first().click();
      assert.equal((await visible()).length, 7);
      assert.deepEqual(queries, [], 'switching filters does not issue a search');
    };
    if (width >= 960) {
      await page.getByRole('heading', { name: 'Starred 2' }).waitFor();
      await capture('sidebar');
      await checkViews(page.getByRole('navigation', {name:'Thread list'}), 'sidebar');
    }
    await button('Thread options').click();
    await button('Remove star').click();
    await page.getByText('Star removed').waitFor();
    assert.equal(await page.locator('.thread-heading .thread-star').count(), 0);
    await button('Undo').click();
    await page.locator('.thread-heading .thread-star').waitFor();
    fail = true;
    await button('Thread options').click();
    await button('Remove star').click();
    await page.getByText('Could not save this star.').waitFor();
    assert.equal(await page.locator('.thread-heading .thread-star').count(), 1);
    await page.locator('.toast.error .toast-close').click();
    // The small-screen switcher shows the same stars, current row and
    // drafts. It closes on navigation, including choosing the current row.
    const back = button('Back');
    const backCount = back.locator('.back-count');
    assert.equal(await backCount.isVisible(), width < 960, 'only show a count when the sidebar is hidden');
    const switcher = page.getByRole('dialog', { name: 'Switch threads' });
    const filter = switcher.getByRole('searchbox', { name: 'Filter threads' });
    await page.locator('.composer textarea').fill('Please try the second sketch.');
    await button('Thread options').click();
    await page.getByRole('button', { name: 'Switch threads' }).click();
    await switcher.getByRole('heading', { name: 'Starred 2' }).waitFor();
    await switcher.getByText('Draft ·').waitFor();
    await capture('switcher');
    await checkViews(switcher, 'switcher');
    await filter.fill('marketplace');
    await switcher.locator('.sidebar-match mark').first().waitFor();
    assert.equal(await switcher.locator('.sidebar-match mark').count(), 3);
    assert.equal(await switcher.locator('.session-field-label').count(), 3);
    await capture('project');
    await filter.fill('weights');
    await switcher.locator('.sidebar-detail mark').waitFor();
    assert.equal(queries.length, 0);
    await filter.fill('slow');
    await filter.press('Enter');
    await switcher.getByText('Searching…').waitFor();
    await filter.fill('prototype');
    releaseSlow();
    const extend = switcher.getByRole('button', { name: 'Search older & archived' });
    await extend.waitFor();
    if (name === 'phone') {
      await page.evaluate(() => {
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: 360 });
        visualViewport.dispatchEvent(new Event('resize'));
      });
      const rect = await switcher.boundingBox();
      assert.ok(rect.y >= 0 && rect.y + rect.height <= 361, 'switcher should fit above the phone keyboard');
      const buttonBox = await extend.boundingBox();
      const listBox = await switcher.locator('.sidebar-list').boundingBox();
      assert.ok(buttonBox.y + buttonBox.height <= listBox.y + listBox.height, 'search action must be fully visible');
      await capture('keyboard');
      await page.evaluate(() => {
        delete visualViewport.height;
        visualViewport.dispatchEvent(new Event('resize'));
      });
    }
    await capture('recent-empty');
    await extend.click();
    await switcher.getByRole('alert').waitFor();
    await switcher.getByRole('button', { name: 'Retry search' }).click();
    await switcher.getByRole('button', { name: 'Load more matches' }).click();
    await switcher.getByText('Searched inbox and archive').waitFor();
    assert.deepEqual(queries.at(-1), { q: 'prototype', archived: true, cursor: 'older' });
    assert.equal(await switcher.locator('.sidebar-row').count(), 2);
    assert.equal(await switcher.locator('.sidebar-row mark').count(), 2);
    assert.equal(await switcher.locator('.unread-count').count(), 0);
    await capture('archive-results');
    await filter.fill('ranking');
    await filter.press('Escape');
    assert.equal(await filter.inputValue(), '');
    await switcher.locator('[aria-current="page"]').click();
    await switcher.waitFor({ state: 'detached' });
    const box = await back.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (engine === 'chromium' && name === 'phone') {
      const session = await page.context().newCDPSession(page);
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await switcher.waitFor();
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await switcher.waitFor();
      await page.mouse.up();
    }
    await filter.fill('design');
    assert.equal(await switcher.locator('.sidebar-row').count(), 1);
    await filter.press('ArrowDown');
    assert.equal(await switcher.locator('a.sidebar-row:focus').count(), 1);
    await page.keyboard.press('Enter');
    await switcher.waitFor({ state: 'detached' });
    await page.locator('.thread-heading').filter({ hasText: 'Design review' }).waitFor();
    await back.focus();
    await back.press('Alt+ArrowDown');
    await switcher.getByText('Draft ·').waitFor();
    if (name === 'tablet') {
      await filter.fill('icon sketches');
      await filter.press('Enter');
    } else {
      await switcher.getByText('App icon sketches').click();
    }
    await page.locator('.thread-heading').filter({ hasText: 'App icon sketches' }).waitFor();
    assert.equal(await page.locator('.composer textarea').inputValue(), 'Please try the second sketch.');
    if (width < 960) {
      // A continuous pull can cancel or pick the previous conversation
      // without first opening a modal. Test native touch in Chromium.
      const touch = engine === 'chromium' && await page.context().newCDPSession(page);
      const pull = async (phase, dx, dy) => {
        if (touch) {
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touch' + phase,
            touchPoints: ['End', 'Cancel'].includes(phase) ? [] : [{ x: x + dx, y: y + dy }],
          });
        } else {
          const type = { Start: 'pointerdown', Move: 'pointermove', End: 'pointerup', Cancel: 'pointercancel' }[phase];
          await back.dispatchEvent(type, { pointerId: 42, isPrimary: true, pointerType: 'touch', button: 0, clientX: x + dx, clientY: y + dy });
        }
      };
      const picks = page.locator('.quick-picks');
      const selected = picks.locator('[data-selected]');
      const update = t => page.evaluate(thread => {
        window.stream.dispatchEvent(new MessageEvent('thread.updated', { data: JSON.stringify({ thread }) }));
      }, t);
      // This unread conversation is much older than the quiet ones.
      await update({ ...entries[0], last_activity_at: ago(800), meta: { project: '/work/studio' } });
      await update({ ...entries[3], title: entries[0].title, meta: { project: '/work/store' } });
      assert.equal(await backCount.textContent(), '1');
      await capture('back-count');
      await pull('Start', 0, 0);
      await pull('Move', 3, 68);
      await selected.getByText('Design review').waitFor();
      await capture('pull-previous');
      assert.equal(await switcher.count(), 0);
      await pull('Move', 10, 122);
      await selected.getByText('Release checklist').waitFor();
      await selected.getByText('studio').waitFor();
      await picks.getByText('store', { exact: true }).waitFor();
      await update({ ...entries[4], unread_count: 3, last_activity_at: ago(0), preview: 'Added the new receipt.' });
      await picks.getByText('Added the new receipt.').waitFor();
      assert.equal(await backCount.textContent(), '2');
      assert.equal(await selected.getByText('studio').count(), 1, 'incoming message must not move the target');
      await capture('pull-unread');
      await pull('Move', 134, 120);
      await picks.getByText('Release to cancel').waitFor();
      await pull('End', 134, 120);
      await picks.waitFor({ state: 'detached' });
      assert.equal(new URL(page.url()).pathname, '/t/2');
      await update({ ...entries[4], pending_questions: 1, unread_count: 3 });
      await back.locator('[data-pending]').waitFor();
      assert.equal(await backCount.textContent(), '2');
      assert.deepEqual(await back.boundingBox(), box);
      await capture('back-question');
      await update({ ...entries[4], unread_count: 3, last_activity_at: ago(0), preview: 'Added the new receipt.' });
      await page.evaluate(() => Object.defineProperty(visualViewport, 'height', { configurable: true, value: 273 }));
      await pull('Start', 0, 0);
      await pull('Move', 2, 122);
      await selected.getByText('Billing dashboard').waitFor();
      await picks.getByText('1 more unread').waitFor();
      const bounds = await picks.boundingBox();
      assert.ok(bounds.y + bounds.height <= 273, 'all choices should fit above the keyboard');
      await capture('pull-keyboard');
      await pull('Cancel', 2, 122);
      await picks.waitFor({ state: 'detached' });
      await page.evaluate(() => { delete visualViewport.height; });
      assert.equal(new URL(page.url()).pathname, '/t/2');
      await pull('Start', 0, 0);
      await pull('Move', 2, 70);
      await selected.getByText('Design review').waitFor();
      await pull('End', 2, 70);
      await page.locator('.thread-heading').filter({ hasText: 'Design review' }).waitFor();
      await pull('Start', 0, 0);
      await pull('Move', 2, 70);
      await selected.getByText('App icon sketches').waitFor();
      await selected.getByText('Please try the second sketch.').waitFor();
      await capture('pull-draft');
      await pull('End', 2, 70);
      await page.locator('.thread-heading').filter({ hasText: 'App icon sketches' }).waitFor();
      assert.equal(await page.locator('.composer textarea').inputValue(), 'Please try the second sketch.');
      if (touch) await touch.detach();
    }
    if (name === 'desktop') {
      const nav = page.getByRole('navigation', { name: 'Thread list' });
      await nav.getByRole('searchbox').fill('prototype');
      await nav.getByRole('button', { name: 'Search older & archived' }).click();
      await nav.getByRole('button', { name: 'Load more matches' }).click();
      await nav.getByText('Searched inbox and archive').waitFor();
      await capture('sidebar-archive');
      await nav.getByRole('link', { name: /Old prototype/i }).click();
      await page.locator('.thread-heading').filter({ hasText: 'Old prototype' }).waitFor();
      assert.equal(await nav.locator('[aria-current=page]').count(), 1);
    }
    await back.click();
    await page.locator('.inbox .thread-row').first().waitFor();
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS starred threads, pagination, sidebar, switcher, drafts and retry');
} finally {
  await browser.close();
  await server.close();
}
