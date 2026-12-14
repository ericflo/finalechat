#!/usr/bin/env node
// Full message search is explicit, private to this tab and linked to the exact message.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-search';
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
    const bodies = [
      'All 42 checks passed. The release notes include the updated installation steps.',
      'Exact matches now appear first. Two-letter searches take 30 ms, down from 85 ms.',
      'The rounded corners match the rest of the app. I’ve attached the final two options.',
      'Keep the sample inbox close to the top so people can try it before signing up.',
      '',
      'تم تحديث التصميم للأجهزة اللوحية.',
      'The tablet navigation stays open while the phone layout uses a drawer.',
    ];
    const originals = entries.map((t, i) => ({ id: 'm'+i, thread_id: t.id, sender: i === 3 ? 'user' : 'agent',
      format: 'text', body: bodies[i], created_at: ago(90 + i * 400), meta: {}, saved: i !== 2 }));
    originals[2].saved = false;
    originals[3].origin = 'token';
    originals[3].body = 'I updated the installation steps for local builds. Please keep the old guide in the archive.';
    originals[4].body = 'The new installation steps worked on my tablet.';
    originals[4].sender = 'user';
    originals[4].origin = 'session';
    const hits = () => originals.map(m => ({
      ...m, title: entries[m.thread_id].title, agent: ['Codex', 'Claude Code', 'Codex', 'eagent'][Number(m.thread_id) % 4],
      preview: m.body, filenames: m.id === 'm2' ? ['icon.svg', 'mobile-installation steps.png'] : m.attachments?.map(a => a.filename) ?? [],
    }));
    const searches = [];
    let fullThread = false;
    let failContext = true;
    const pausedSearch = [];
    let releaseSearch;
    const heldPage = new Promise(resolve => { releaseSearch = resolve; });
    const recent = Array.from({ length: 50 }, (_, i) => ({
      ...originals[6], id: 'newer' + i, created_at: ago(80-i),
      body: ['Did we check the phone layout?', 'The list keeps your place when you rotate the screen.'][i%2],
      sender: i%2 ? 'agent' : 'user', origin: i%2 ? 'token' : 'session',
    }));
    const earlier = [
      'The inbox now fits eleven threads on a phone.',
      'Can you show me the inbox on a tablet?',
      'I moved the filters above the inbox and kept the selected conversation visible.',
      'The inbox list stays in place after a reply.',
      'The screenshots are ready for review.',
      'What does the inbox look like with larger text?',
      'The new inbox keeps the first unread reply in view.',
      'Try the inbox with longer titles.',
      'I shortened the inbox labels on the narrowest screens.',
      'Could we make archived threads easier to find in the inbox?',
      'The archive is now a tab in the inbox.',
      'All inbox tests passed on the three browsers.',
    ].map((body, i) => ({
      ...originals[6], id: 'earlier' + i, created_at: ago(2600 + i*220), title: entries[6].title, agent: 'Codex',
      sender: [1, 5, 7, 9].includes(i) ? 'user' : 'agent', origin: [1, 5, 7].includes(i) ? 'session' : 'token',
      preview: body, body, filenames: i === 4 ? ['inbox-tablet.png'] : [], saved: i === 3,
    }));
    let failPage = false;
    let refresh;
    const holdRefresh = () => {
      let release;
      refresh = new Promise(resolve => { release = resolve; });
      return release;
    };
    const routeApp = async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 1 }, features: [] });
      if (p === '/threads') return json({ threads: url.searchParams.get('q') ? [] : entries });
      if (p === '/messages/search') {
        assert.equal(req.method(), 'POST');
        assert.equal(url.search, '');
        const { q, cursor, from, with_files, thread_id } = req.postDataJSON();
        searches.push(q);
        if (fullThread) {
          assert.equal(thread_id, '6');
          if (q === 'legacy') return json({ messages: hits() });
          if (q === 'mixed') return json({ thread_id, messages: hits() });
          if (q === 'cycle') return json({ thread_id, messages: [], next_cursor: cursor === 'a' ? 'b' : 'a' });
          if (q === 'palette') {
            pausedSearch.push(cursor);
            if (!cursor) return json({ thread_id, messages: [], next_cursor: 'older', searched_through: ago(2500) });
            if (pausedSearch.length === 2) await heldPage;
            return json({ thread_id, messages: [] });
          }
          if (q === 'inbox' && !from && !with_files && !cursor) {
            return json({ thread_id, messages: [], next_cursor: 'prior', searched_through: ago(2500) });
          }
          return json({ thread_id, messages: earlier.filter(m =>
            (!from || (from === 'me' ? m.origin === 'session' : from === 'agent' ? m.sender === 'agent' : m.sender === 'user' && m.origin === 'token')) &&
            (!with_files || m.filenames.length) && [m.body, ...m.filenames].join(' ').toLowerCase().includes(q)) });
        }
        if (cursor && failPage) return json({ error: { message: 'Offline.' } }, 503);
        const matches = hits().filter(m => {
          if (from === 'me' && m.origin !== 'session') return false;
          if (from === 'terminal' && m.origin !== 'token') return false;
          if (from === 'agent' && m.sender !== 'agent') return false;
          if (with_files && !m.filenames.length) return false;
          return [m.preview, ...m.filenames].join(' ').toLowerCase().includes(q.toLowerCase());
        });
        if (q === 'archive' && !cursor) return json({ messages: [], next_cursor: 'older', searched_through: ago(1500) });
        if (q === 'slow') await new Promise(resolve => setTimeout(resolve, 1000));
        return json({ messages: !cursor ? matches.slice(0,3) : cursor === 'older' ? matches : matches.slice(3),
          next_cursor: !cursor && matches.length > 3 ? 'next' : undefined,
          searched_through: !cursor && matches.length > 3 ? matches[2].created_at : undefined });
      }
      const selected = entries.find(t => p === '/threads/' + t.id);
      if (selected) return json({ thread: selected });
      if (fullThread && p === '/threads/6/messages') {
        const limit = Number(url.searchParams.get('limit'));
        if (limit === 3 || limit === 12) {
          const before = url.searchParams.get('before');
          const after = url.searchParams.get('after');
          if (after) assert.equal(url.searchParams.get('tombstones'), 'false');
          const nearby = (start, count) => Array.from({ length: count }, (_, index) => {
            const i = start + index;
            return { ...earlier[11], id: 'nearby' + i, created_at: ago(5020 - i*4),
              body: ['Tested the iPad in portrait.', 'All the links work.', 'The phone screenshot is ready.'][Math.abs(i)%3] };
          });
          if (limit === 3) {
            assert.equal(before || after, 'earlier11');
            return json({ messages: nearby(before ? -3 : 1, 3), has_more: true });
          }
          if (before) {
            assert.equal(before, 'nearby-3');
            if (failContext) return json({ error: { message: 'Offline.' } }, 503);
            return json({ messages: nearby(-15, 12), has_more: false });
          }
          assert.equal(after, 'nearby3');
          return json({ messages: [...nearby(4, 11), originals[6]], has_more: true });
        }
        const batch = url.searchParams.has('after') ? [] : [originals[6], ...recent];
        return json({ messages: batch, has_more: batch.length > 0 });
      }
      if (fullThread && p.startsWith('/messages/earlier')) return json({ message: earlier.find(m => p === '/messages/' + m.id) });
      const msg = originals.find(m => p === '/messages/' + m.id || p === '/messages/' + m.id + '/saved');
      if (msg && req.method() === 'PUT') {
        msg.saved = req.postDataJSON().saved;
        return json({ message_id: msg.id, thread_id: msg.thread_id, saved: msg.saved });
      }
      if (msg) return json({ message: msg });
      if (p === '/threads/1/messages' && url.searchParams.has('after')) await refresh;
      if (p.endsWith('/messages')) return json({ messages: originals.filter(m => p === '/threads/'+m.thread_id+'/messages'), has_more: false });
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    };
    await page.route('**/*', routeApp);
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const threads = page.getByRole('searchbox', { name: 'Search threads' });
    const field = page.getByRole('searchbox', { name: 'Search messages and filenames' });
    const rows = page.locator('.saved-entry');
    const search = async term => {
      await field.fill(term);
      await field.press('Enter');
    };
    const event = (type, detail) => page.evaluate(([type, data]) =>
      window.stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })), [type, detail]);
    await page.goto(base + '/');
    await page.getByText('App icon sketches').waitFor();
    await threads.fill('installation steps');
    await page.getByText('No matching threads', { exact: true }).waitFor();
    assert.equal(searches.length, 0, 'typing ran a full message search');
    await capture('offer');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 320 });
      const offer = await button('Search all messages').boundingBox();
      assert.ok(offer.y + offer.height <= 320, 'offer should be reachable above a phone keyboard');
      await capture('short-offer');
    }
    if (name === 'desktop') await threads.press('Enter');
    else await button('Search all messages').tap();
    if (name === 'phone') await page.setViewportSize({ width, height });
    await rows.nth(2).waitFor();
    assert.match(await rows.filter({ hasText: 'Welcome page' }).locator('.saved-from').textContent(), /^Terminal/);
    assert.equal(await field.inputValue(), 'installation steps');
    assert.ok(!page.url().includes('installation'));
    assert.equal(await rows.locator('mark').count(), 3);
    assert.equal(await rows.locator('.saved-files bdi').textContent(), 'mobile-installation steps.png');
    await page.getByText('Searched back to', { exact: false }).waitFor();
    await capture('results');
    const reader = page.getByRole('region', { name: 'Message reader' });
    const read = button('Read results');
    const readerRequests = [];
    const record = req => readerRequests.push(new URL(req.url()).pathname);
    page.on('request', record);
    await read.click();
    await reader.getByText(originals[0].body).waitFor();
    assert.equal(await reader.locator('.reader-hits').count(), 0);
    await capture('reader');
    const shortNext = await button('Next result').boundingBox();
    if (name !== 'desktop') {
      const touch = engine === 'chromium' && await page.context().newCDPSession(page);
      const body = reader.locator('.original-content');
      const peek = reader.locator('.reader-neighbor');
      const pull = async (sign, action) => {
        await body.evaluate(el => Promise.all(el.parentElement.getAnimations().map(a => a.finished)));
        const box = await body.boundingBox();
        const y = box.y + box.height / 2;
        const send = (kind, fraction) => {
          const x = box.x + box.width * (.5 + sign * fraction);
          return touch ? touch.send('Input.dispatchTouchEvent', {
            type: 'touch' + kind, touchPoints: kind === 'End' ? [] : [{ x, y }],
          }) : body.dispatchEvent({ Start: 'pointerdown', Move: 'pointermove', End: 'pointerup' }[kind], {
            pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0,
          });
        };
        await send('Start', -.32);
        for (let i = 1; i <= 8; i++) await send('Move', -.32 + .08 * i);
        if (action === 'limit') assert.ok(await peek.isHidden());
        else await peek.waitFor();
        if (action === 'reverse') {
          await peek.getByText('App icon sketches').waitFor();
          await capture('reader-swipe');
          await send('Move', -.3);
        }
        await send('End', action === 'reverse' ? -.3 : .32);
        await peek.waitFor({ state: 'hidden' });
      };
      const reads = () => readerRequests.filter(path => path.startsWith('/api/v1/messages/'));
      const before = reads();
      await pull(1, 'limit');
      await pull(-1, 'reverse');
      assert.deepEqual(reads(), before, 'peeking should only use existing results');
      await pull(-1, 'advance');
      await body.getByText(originals[2].body).waitFor();
      await pull(1, 'advance');
      await body.getByText(originals[0].body).waitFor();
      if (touch) await touch.detach();
    }
    await reader.getByRole('button', { name: 'Next result' }).click();
    await reader.getByText(originals[2].body).waitFor();
    const saveHit = reader.getByRole('button', { name: 'Save message' });
    const removeHit = reader.getByRole('button', { name: 'Remove from saved messages' });
    await saveHit.press('Enter');
    await removeHit.waitFor();
    await page.locator('.saved-list .bookmark[aria-pressed=true]').nth(2).waitFor();
    await capture('reader-save');
    await removeHit.press('Enter');
    await saveHit.waitFor();
    await page.keyboard.press('ArrowRight');
    await reader.getByText(originals[3].body).waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement === document.querySelectorAll('.saved-entry')[2]);
    const firstURL = '**/api/v1/messages/m0';
    let delayed;
    let attempts = 0;
    const readerReport = ['## Deployment notes', ...Array.from({ length: 32 }, (_, i) =>
      i === 16 ? 'The **installation steps** work on all three platforms.' :
      i === 29 ? '**Installation** steps for the desktop app use the same command. The installation steps for the server are in the release notes.' :
      'Check ' + (i+1) + ' passed. The updated build is ready for review.')].join('\n\n');
    await page.route(firstURL, route => {
      attempts++;
      if (attempts === 1) return route.fulfill({ status: 503, json: { error: { message: 'Offline.' } } });
      if (attempts === 2) return route.fulfill({ json: { message: { ...originals[0], body: readerReport, format: 'markdown' } } });
      delayed = route;
    });
    await rows.first().press('Space');
    await reader.getByRole('button', { name: 'Retry' }).click();
    await reader.getByText('Deployment notes').waitFor();
    await page.waitForFunction(() => {
      const body = document.querySelector('.original-content');
      const rect = body.querySelector('strong mark').getBoundingClientRect();
      const box = body.getBoundingClientRect();
      return body.scrollTop > 0 && rect.top >= box.top && rect.bottom <= box.bottom &&
        document.querySelector('.reader-pager').getBoundingClientRect().bottom <= innerHeight;
    });
    assert.ok(await reader.evaluate(el => {
      const controls = el.querySelectorAll('header button, .reader-pager button, .reader-hits button, .reader-copy, .bookmark');
      return [...controls].every(button => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return width >= 44 && height >= 44 && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
    }), 'reader buttons stay reachable beside the match counter');
    await capture('reader-long');
    const longNext = await button('Next result').boundingBox();
    assert.ok(Math.abs(shortNext.y - longNext.y) < 2 && Math.abs(shortNext.x - longNext.x) < 2,
      'paging from a note to a report keeps Next under the pointer');
    const passage = reader.locator('.original-content');
    const text = await passage.textContent();
    const firstTop = await passage.evaluate(el => el.scrollTop);
    const count = reader.locator('.reader-hits [role="status"]');
    assert.equal(await count.textContent(), '1/3');
    await button('Next match in message').click();
    assert.equal(await count.textContent(), '2/3');
    assert.ok(await passage.evaluate(el => el.scrollTop) > firstTop);
    assert.deepEqual(await passage.locator('mark').allTextContents(), ['Installation', ' steps']);
    await capture('reader-second');
    await passage.press('Enter');
    assert.equal(await count.textContent(), '3/3');
    await passage.press('Enter');
    assert.equal(await count.textContent(), '1/3');
    await passage.press('Shift+Enter');
    assert.equal(await count.textContent(), '3/3');
    await button('Previous match in message').click();
    assert.equal(await count.textContent(), '2/3');
    assert.equal(await passage.textContent(), text);
    await button('Next result').click();
    await reader.getByText(originals[2].body).waitFor();
    const heldHeight = await reader.locator('.original-content').evaluate(el => el.offsetHeight);
    const pending = page.waitForRequest(firstURL);
    await button('Previous result').click();
    await pending;
    if (name !== 'desktop') {
      assert.equal(await reader.locator('.reader-loading').evaluate(el => el.offsetHeight), heldHeight);
    }
    await button('Next result').click();
    await reader.getByText(originals[2].body).waitFor();
    await delayed.fulfill({ json: { message: originals[0] } });
    await page.unroute(firstURL);
    assert.ok(await reader.getByText(originals[2].body).isVisible());
    if (name === 'desktop') {
      await rows.first().focus();
      await page.keyboard.press('ArrowDown');
      await reader.getByText(originals[2].body).waitFor();
      await rows.first().click();
      await reader.getByText(originals[0].body).waitFor();
    }
    await reader.getByRole('button', { name: 'Close reader' }).click();
    await reader.waitFor({ state: 'detached' });
    page.off('request', record);
    assert.ok(!readerRequests.some(path => path.startsWith('/api/v1/threads/')), 'reading a result must not open or mark the thread read');
    await field.press('ArrowDown');
    await page.keyboard.press('End');
    assert.ok(await rows.last().evaluate(el => el === document.activeElement));
    await capture('keyboard-result');
    await page.keyboard.press('Home');
    assert.ok(await rows.first().evaluate(el => el === document.activeElement));
    await page.keyboard.press('ArrowUp');
    assert.ok(await field.evaluate(el => el === document.activeElement));
    assert.equal(await field.inputValue(), 'installation steps');
    const sender = label => page.getByRole('radio', { name: label, exact: true });
    const selectSender = label => page.locator('.message-senders label').getByText(label, { exact: true }).click();
    const files = button('With files');
    await selectSender('You');
    await rows.filter({ hasText: 'Billing dashboard' }).waitFor();
    assert.equal(await rows.count(), 1);
    await sender('You').press('ArrowRight');
    await rows.filter({ hasText: 'Welcome page' }).waitFor();
    assert.ok(await sender('Terminal').isChecked());
    assert.equal(await rows.count(), 1);
    await files.click();
    await page.getByText('No matching messages').waitFor();
    await capture('no-files');
    await button('Clear filters').click();
    await rows.nth(2).waitFor();
    assert.ok(await sender('All').isChecked());
    assert.equal(await files.getAttribute('aria-pressed'), 'false');
    await selectSender('Agents');
    await rows.nth(1).waitFor();
    assert.equal(await rows.count(), 2);
    await files.click();
    await rows.locator('.saved-files').nth(1).waitFor();
    assert.deepEqual(await rows.locator('.saved-files bdi').allTextContents(), ['icon.svg', 'mobile-installation steps.png']);
    assert.equal(await rows.count(), 1);
    await capture('agent-files');
    await rows.first().click();
    await page.locator('#message-m2').waitFor();
    await button('Back').click();
    await rows.locator('.saved-files').nth(1).waitFor();
    assert.ok(await sender('Agents').isChecked());
    assert.equal(await files.getAttribute('aria-pressed'), 'true');
    assert.equal(await rows.count(), 1);
    assert.equal(new URL(page.url()).search, '');
    await files.click();
    await rows.nth(1).waitFor();
    await selectSender('All');
    await rows.nth(2).waitFor();
    await button('Save message').click();
    await page.getByText('Message saved').waitFor();
    failPage = true;
    await button('Search older messages').click();
    await button('Retry').waitFor();
    assert.equal(await rows.count(), 3);
    failPage = false;
    await button('Retry').click();
    await rows.nth(3).waitFor();
    await rows.nth(3).click();
    await page.locator('#message-m4').waitFor();
    await button('Back').click();
    await rows.nth(3).waitFor();
    await rows.nth(3).press('Space');
    await reader.getByText(originals[4].body).waitFor();
    await event('message.deleted', { thread: entries[4], message_id: 'm4' });
    await reader.waitFor({ state: 'detached' });
    await rows.nth(3).waitFor({ state: 'detached' });
    assert.equal(await rows.count(), 3);

    await field.fill('archive');
    await selectSender('Terminal');
    await page.getByText('No matches so far').waitFor();
    await capture('older');
    await button('Search older messages').click();
    await rows.first().waitFor();
    await rows.first().click();
    await page.locator('#message-m3').waitFor();
    await button('Back').click();
    await rows.first().waitFor();
    assert.equal(await field.inputValue(), 'archive');
    assert.ok(await sender('Terminal').isChecked());
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.locator('mark').textContent(), 'archive');
    const excerpt = rows.locator('.saved-preview');
    const hitVisible = () => excerpt.evaluate(el => {
      const mark = el.querySelector('mark').getClientRects()[0];
      return !!mark && mark.bottom <= el.getBoundingClientRect().bottom + 1;
    });
    assert.ok(await hitVisible());
    if (await excerpt.evaluate(el => el.clientWidth >= 36 * parseFloat(getComputedStyle(el.parentNode).fontSize))) {
      assert.equal(await excerpt.innerText(), originals[3].body);
    }
    await capture('excerpt');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      const root = page.locator('html');
      const original = await root.evaluate(el => el.style.getPropertyValue('--chat-size'));
      await root.evaluate(el => el.style.setProperty('--chat-size', '21px'));
      assert.ok(await hitVisible(), 'the hit must remain inside three lines at the largest text size');
      await capture('excerpt-large');
      await root.evaluate((el, value) => el.style.setProperty('--chat-size', value), original);
      await page.setViewportSize({ width, height });
    }
    await field.fill('slow');
    await selectSender('All');
    await page.getByText('Searching messages…').waitFor();
    await search('exact matches');
    await rows.filter({ hasText: 'Search ranking' }).waitFor();
    await page.waitForTimeout(1050);
    assert.equal(await rows.count(), 1);
    await page.keyboard.press('Control+k');
    assert.ok(await field.evaluate(el => el === document.activeElement));
    await field.press('Escape');
    await page.getByText('Find a message or file').waitFor();
    assert.equal(await rows.count(), 0);
    if (name === 'phone') {
      for (const w of [500, 390, 375, 366, 360, 320]) {
        await page.setViewportSize({ width: w, height: 568 });
        assert.ok(await page.locator('.message-filters').evaluate(el =>
          el.scrollWidth <= el.clientWidth + 1 &&
          [...el.querySelectorAll('label,button')].every(b => b.offsetHeight >= 44 && b.offsetWidth >= 40)
        ), 'filter size at ' + w);
      }
      await search('installation steps');
      await rows.nth(2).waitFor();
      await capture('narrow');
      assert.ok(await page.locator('.saved-page').evaluate(el => el.scrollWidth <= el.clientWidth+1));
    }
    await button('Back').click();
    await threads.waitFor();
    assert.equal(await threads.inputValue(), 'installation steps');
    assert.ok(!await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]).includes('installation steps')));
    // Keep a cross-thread search beside the selected passage on larger
    // screens. The same controls fit in the switcher above a phone keyboard.
    await page.setViewportSize({ width, height });
    await page.goto(base + '/t/6');
    await page.locator('#message-m6').waitFor();
    const draft = page.locator('.composer textarea');
    await draft.fill('What about the tablet?');
    if (name === 'phone') {
      await button('Back').press('Alt+ArrowDown');
    } else if (name === 'tablet') {
      await button('Show thread list').tap();
      await page.getByRole('separator', { name: 'Thread list width' }).press('Home');
    }
    const list = name === 'phone' ? page.getByRole('dialog', { name: 'Switch threads' })
      : page.getByRole('navigation', { name: 'Thread list' });
    const query = list.getByRole('searchbox');
    const results = list.locator('.sidebar-message');
    const scope = list.getByRole('button', { name: 'Search messages and filenames' });
    searches.length = 0;
    await list.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)));
    const top = (await query.boundingBox()).y;
    await query.fill('installation steps');
    await scope.waitFor();
    assert.equal(searches.length, 0);
    await capture('switch-offer');
    if (name === 'desktop') await query.press('Shift+Enter');
    else await scope.tap();
    await results.nth(2).waitFor();
    assert.equal(await results.locator('mark').count(), 3);
    assert.equal(await results.locator('.sidebar-file bdi').textContent(), 'mobile-installation steps.png');
    assert.ok(await list.locator('.message-filters').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await results.evaluateAll(rows => rows.every(el => el.scrollWidth <= el.clientWidth + 1)));
    assert.ok(Math.abs((await query.boundingBox()).y - top) <= 2, 'typing moved the field');
    await capture('switch-messages');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 360 });
      await capture('switch-keyboard');
      const first = await results.first().boundingBox();
      assert.ok(first.y + first.height <= 360);
      await page.setViewportSize({ width, height });
    }
    await files.click();
    await results.nth(1).waitFor({ state: 'detached' });
    await results.first().locator('.sidebar-file').waitFor();
    await files.click();
    await results.nth(2).waitFor();
    failPage = true;
    await button('Search older messages').click();
    await button('Retry').waitFor();
    failPage = false;
    await button('Retry').click();
    await results.nth(3).waitFor();
    const requests = searches.length;
    await query.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('#message-m0').waitFor();
    assert.equal(new URL(page.url()).search, '?m=m0');
    if (name === 'phone') {
      await list.waitFor({ state: 'detached' });
    } else {
      await page.locator('#message-m0[tabindex="-1"]').waitFor();
      assert.ok(await results.first().evaluate(el => document.activeElement === el));
      assert.equal(await page.locator('#message-m0 .bubble').evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
      await page.keyboard.press('ArrowDown');
      assert.ok(await results.nth(1).evaluate(el => document.activeElement === el));
      await page.keyboard.press('ArrowUp');
      assert.equal(await results.first().getAttribute('aria-current'), 'location');
      await results.nth(3).click();
      await page.locator('#message-m4').waitFor();
      await capture('switch-selected');
      await page.goBack();
      await page.locator('#message-m0').waitFor();
      assert.equal(await results.count(), 4);
      assert.equal(searches.length, requests, 'switching must not restart the search');
      await event('message.deleted', { thread: entries[4], message_id: 'm4' });
      await results.nth(3).waitFor({ state: 'detached' });
      await query.fill('slow');
      const started = page.waitForRequest(req => req.url().endsWith('/messages/search') && req.postDataJSON().q === 'slow');
      await scope.click();
      await list.getByText('Searching messages…').waitFor();
      await started;
      await query.fill('design review');
      await list.getByRole('link', { name: /Design review/ }).click();
      await page.locator('#message-m6').waitFor();
      assert.equal(await draft.inputValue(), 'What about the tablet?');
      await page.waitForTimeout(1050);
      assert.equal(await results.count(), 0);
      assert.equal(searches.at(-1), 'slow');
    }
    assert.ok(!await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]).includes('installation steps')));
    // A linked search hit can be many screens down in a folded report.
    const lead = [
      '### Keyboard and screen readers',
      'I tested the thread list, message actions and file previews using only the keyboard.',
      'The filter remembers its selection when a new update arrives. The active conversation stays in view.',
      'Use the arrow keys to move to a result, then press Enter to read it. Escape returns to the field.',
      'The selected row now has a visible focus outline in both color schemes.',
    ];
    const report = [
      '# Accessibility review',
      ...Array(4).fill(lead).flat(),
      '### On a phone',
      'The first pass uncovered a problem with the reply control.',
      '**VoiceOver** used to read the entire message twice when you swiped right. It now announces the quote once and moves to the reply field.',
      'The keyboard stays open if you change the quote. You can resume typing where you left off.',
      'VoiceOver also announces the time and sender.',
      '## On a tablet',
      'The list keeps its width after you rotate the screen. Dragging the divider keeps the current message in view.',
      'On a tablet, *Voice*Over reads the thread title before the number of unread replies.',
      ...Array(3).fill(lead).flat(),
    ];
    originals[1].body = report.join('\n\n');
    originals[1].format = 'markdown';
    entries[1].title = 'Accessibility review';
    await page.goto(base + '/search');
    await search('voiceover');
    await rows.first().click();
    await page.locator('#message-m1[tabindex="-1"]').waitFor();
    const centered = selector => page.waitForFunction(selector => {
      const target = document.querySelector(selector);
      if (!target) return false;
      const { top, height } = target.getBoundingClientRect();
      const start = document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom;
      const end = document.querySelector('.composer-wrap').getBoundingClientRect().top;
      return !document.querySelector('.thread-refresh') && Math.abs(top + height / 2 - (start + end) / 2) < 8;
    }, selector);
    const word = '#message-m1 .body strong';
    await centered(word);
    const highlight = () => page.evaluate(() => CSS.highlights?.get('linked-hit')?.values().next().value?.toString());
    if (await page.evaluate(() => !!CSS.highlights)) assert.equal(await highlight(), 'VoiceOver');
    await capture('passage');
    await button('Back').click();
    await rows.first().waitFor();
    assert.equal(await field.inputValue(), 'voiceover');
    assert.equal(await highlight(), undefined);
    // Keep the third match, including both sides of the formatting
    // boundary, when leaving the reader for the full conversation.
    await rows.first().press('Space');
    await reader.getByText('1/3', { exact: true }).waitFor();
    await button('Previous match in message').click();
    await reader.getByText('3/3', { exact: true }).waitFor();
    await capture('third-in-reader');
    await reader.getByRole('link', { name: 'Show in thread' }).click();
    await centered('#message-m1 .body em');
    if (await page.evaluate(() => !!CSS.highlights)) assert.equal(await highlight(), 'VoiceOver');
    await capture('third-in-thread');
    assert.ok(!await page.evaluate(() => /voiceover/i.test(JSON.stringify([location.href, localStorage, sessionStorage, history.state]))));
    await button('Back').click();
    await rows.first().waitFor();
    assert.equal(await field.inputValue(), 'voiceover');
    const finish = holdRefresh();
    await rows.first().click();
    const checking = page.locator('.thread-refresh');
    await checking.waitFor();
    finish();
    await centered(word);
    if (name === 'phone') {
      // Once the reader scrolls, removing the loading strip should
      // preserve the position they chose instead of reapplying the hit.
      await button('Back').click();
      const finishReading = holdRefresh();
      await rows.first().click();
      await checking.waitFor();
      const before = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 215);
      await page.waitForFunction(y => scrollY > y + 150, before);
      const moved = await page.evaluate(() => scrollY);
      finishReading();
      await checking.waitFor({ state: 'detached' });
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - moved) < 3);
    } else {
      await query.fill('on a tablet');
      await query.press('Shift+Enter');
      await results.first().click();
      const heading = '#message-m1 .body h2';
      await centered(heading);
      const length = await page.evaluate(() => { scrollTo(0, 0); return history.length; });
      await results.first().click();
      await centered(heading);
      assert.equal(await page.evaluate(() => history.length), length);
      await query.fill('voiceover');
      await query.press('Shift+Enter');
      await results.first().click();
      await centered(word);
      if (await page.evaluate(() => !!CSS.highlights)) assert.equal(await highlight(), 'VoiceOver');
      await capture('sidebar-passage');
    }
    assert.ok(!await page.evaluate(() => /voiceover/i.test(JSON.stringify([location.href, localStorage, sessionStorage, history.state]))));
    await page.reload();
    await page.locator('#message-m1[tabindex="-1"]').waitFor();
    assert.equal(await highlight(), undefined, 'copied links and reloads have no private search hint');

    // Filenames on gallery buttons are not body text. Keep the selected
    // screenshot through a trip to the thread and a separate local Find.
    originals[1].attachments = ['Contrast-phone.png', 'Contrast-tablet.png', 'Contrast-desktop.png', 'Contrast.log'].map((filename, i) => {
      const url = '/api/v1/attachments/check-' + i;
      return { id: 'check-' + i, filename, message_id: 'm1', thread_id: '1', size: 256, created_at: ago(30), url,
        ...(i === 3 ? { kind: 'file', content_type: 'text/plain' } :
          { kind: 'image', content_type: 'image/png', thumb_url: url + '/thumb', width: [390, 820, 1366][i], height: [844, 1180, 900][i] }) };
    });
    const samples = process.env.FINALECHAT_GALLERY_FIXTURES;
    await page.route('**/api/v1/attachments/check-*/thumb', route => {
      const index = Number(/check-(\d+)/.exec(route.request().url())[1]);
      return route.fulfill(samples
        ? { path: path.join(samples, (index+1) + '.png'), contentType: 'image/png' }
        : { path: path.join(root, 'web/public/og.jpg'), contentType: 'image/jpeg' });
    });
    await page.goto(base + '/search');
    await search('contrast');
    await rows.first().waitFor();
    await button('Read results').click();
    const imageHit = reader.locator('.att-image[data-reader-hit]');
    await imageHit.waitFor();
    assert.equal(await imageHit.getAttribute('title'), 'Contrast-phone.png');
    await reader.getByText('1/4', { exact: true }).waitFor();
    await button('Next match in message').click();
    await reader.locator('.att-image img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    assert.equal(await imageHit.getAttribute('title'), 'Contrast-tablet.png');
    assert.ok(await imageHit.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const reader = el.closest('.original-content').getBoundingClientRect();
      return rect.top >= reader.top && rect.bottom <= reader.bottom;
    }));
    await capture('reader-attachment');
    await reader.getByRole('link', { name: 'Show in thread' }).click();
    const linked = page.locator('#message-m1 .att-image[data-linked-hit]');
    await linked.waitFor();
    assert.equal(await linked.getAttribute('title'), 'Contrast-tablet.png');
    await linked.locator('img').evaluate(el => el.decode());
    await capture('linked-attachment');
    await button('Find in thread').click();
    const local = page.getByRole('searchbox', { name: 'Find in thread' });
    await local.fill('contrast.log');
    const log = page.locator('#message-m1 .att-file[data-thread-hit]');
    await log.waitFor();
    await capture('find-attachment');
    await button('Close search').click();
    await log.waitFor({ state: 'detached' });
    assert.equal(await linked.getAttribute('title'), 'Contrast-tablet.png');
    await button('Back').click();
    await rows.first().waitFor();
    await rows.first().click();
    await linked.waitFor();
    assert.equal(await linked.getAttribute('title'), 'Contrast-phone.png');

    fullThread = true;
    await page.goto(base + '/t/6');
    await page.locator('#message-m6').waitFor();
    await draft.fill('Check these on a phone.');
    await button('Find in thread').click();
    const find = page.getByRole('searchbox', { name: 'Find in thread' });
    const fullSearch = button('Search full thread');
    const beforeFind = searches.length;
    await find.fill('inbox');
    await page.getByText('No matches loaded').waitFor();
    assert.equal(searches.length, beforeFind, 'typing in Find stays local');
    if (name === 'phone') await page.setViewportSize({ width: 320, height: 580 });
    assert.ok(await page.locator('.find-info').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(await button('Load earlier messages').count(), 0);
    const anchor = page.locator('#message-newer18');
    const place = () => anchor.evaluate(el => el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom);
    await anchor.evaluate(el => scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await page.waitForFunction(() => document.querySelector('[data-reading-thread]'));
    const offset = await place();
    await capture('find-history');
    if (name === 'desktop') await find.press('Control+Enter');
    else await fullSearch.tap();
    await rows.nth(11).waitFor();
    assert.deepEqual(searches.slice(beforeFind), ['inbox', 'inbox'], 'full thread search should skip the empty first batch');
    assert.equal(await field.inputValue(), 'inbox');
    assert.equal(page.url(), base + '/search?thread=6');
    assert.equal(await rows.locator('mark').count(), 12);
    assert.equal(await rows.locator('.saved-heading').count(), 0);
    assert.match(await rows.nth(1).innerText(), /Can you show me the inbox/);
    assert.ok(await page.locator('.thread-results').evaluate(el => el.scrollWidth <= el.clientWidth));
    if (name === 'phone') {
      await capture('narrow-history');
      await page.setViewportSize({ width, height });
    }
    await capture('history');
    await field.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.locator('#message-earlier11[tabindex="-1"]').waitFor();
    await button('Show context').waitFor();
    if (await page.evaluate(() => !!CSS.highlights)) await page.waitForFunction(() => CSS.highlights.get('linked-hit')?.size);
    await capture('history-arrival');
    const context = page.getByRole('region', { name: 'Selected archived message' });
    const neighbors = context.locator('.msg');
    await button('Show context').click();
    await neighbors.nth(6).waitFor();
    assert.equal(await neighbors.count(), 7);
    await capture('history-context');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      const gap = context.locator('.linked-gap');
      await gap.evaluate(el => el.scrollIntoView({ block: 'center' }));
      assert.ok(await gap.evaluate(el => document.documentElement.scrollWidth <= innerWidth &&
        [el, ...el.children].every(child => child.scrollWidth <= child.clientWidth + 1)));
      await capture('narrow-context');
      await page.setViewportSize({ width, height });
    }
    await button('Show earlier messages').click();
    const retryContext = button('Retry loading earlier messages');
    await retryContext.waitFor();
    assert.equal(await neighbors.count(), 7);
    failContext = false;
    // A boundary deleted during a retry remains a valid paging cursor.
    await event('message.deleted', { thread: entries[6], message_id: 'nearby-3' });
    await context.locator('#message-nearby-3').waitFor({ state: 'detached' });
    const firstRow = context.locator('#message-nearby-2');
    const rowTop = () => firstRow.evaluate(el => el.getBoundingClientRect().top);
    await retryContext.scrollIntoViewIfNeeded();
    const y = await rowTop();
    await retryContext.click();
    await context.locator('#message-nearby-15').waitFor();
    assert.ok(Math.abs(await rowTop() - y) < 2, 'prepending to a deep link moved the reading position');
    assert.equal(await neighbors.count(), 18);
    assert.equal(await button('Show earlier messages').count(), 0);
    await context.getByRole('button', { name: /^Read after/ }).click();
    await context.locator('#message-nearby14').waitFor();
    assert.equal(await neighbors.count(), 29);
    assert.equal(await page.locator('#message-m6').count(), 1, 'the end of context should not duplicate recent rows');
    assert.equal(await context.locator('.linked-gap button').count(), 0);
    await button('Hide context').click();
    assert.equal(await neighbors.count(), 1);
    await button('Show context').click();
    assert.equal(await neighbors.count(), 29);
    await button('Back').click();
    await rows.nth(11).waitFor();
    assert.equal(await field.inputValue(), 'inbox');
    assert.equal(page.url(), base + '/search?thread=6');
    await files.click();
    await page.waitForFunction(() => document.querySelectorAll('.saved-entry').length === 1);
    assert.equal(await rows.locator('.saved-files bdi').innerText(), 'inbox-tablet.png');
    await selectSender('You');
    await page.getByText('No matching messages').waitFor();
    await button('Clear filters').click();
    await rows.nth(11).waitFor();
    await search('palette');
    await page.getByText(/Searching before/).waitFor();
    await capture('searching');
    await button('Stop searching').click();
    releaseSearch();
    await page.getByText('No matches so far').waitFor();
    await button('Search older messages').click();
    await page.getByText('No matching messages').waitFor();
    assert.deepEqual(pausedSearch, [undefined, 'older', 'older'], 'resume must start from the last completed batch');
    for (const q of ['legacy', 'mixed', 'cycle']) {
      await search(q);
      await page.getByRole('alert').waitFor();
      assert.equal(await rows.count(), 0);
    }
    assert.equal(searches.filter(q => q === 'cycle').length, 3);
    await button('Back').click();
    await page.locator('#message-m6').waitFor();
    assert.equal(page.url(), base + '/t/6');
    assert.equal(await draft.inputValue(), 'Check these on a phone.');
    await page.waitForFunction(() => !document.querySelector('.thread-refresh'));
    assert.ok(Math.abs(offset - await place()) < 2, 'Back to the original conversation restores the reading position');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS cross-thread message search, empty batches, retries, deletion, deep links and cancellation');
} finally {
  await browser.close();
  await server.close();
}
