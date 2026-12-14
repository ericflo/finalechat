#!/usr/bin/env node
// Keep a reading position through a visit to Saved and a history Back.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-reading';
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
    let failEarlier = false;
    const earlierRequests = [];
    let readCount = 0;
    let delayThread = false;
    let requested, releaseThread;
    const requestedThread = new Promise(resolve => { requested = resolve; });
    const resumeThread = new Promise(resolve => { releaseThread = resolve; });
    const project = thread('a', 'Search ranking', { agent: 'Codex' });
    const review = thread('b', 'Checkout redesign', { agent: 'Claude', preview: 'The tablet layout is ready.' });
    // Local days cross a DST boundary and include last year's archive.
    const start = (Math.floor(Date.now() / 86400000) - 90) * 86400000 + 19 * 3600000;
    const at = i => new Date(start + (i < 16 ? -366 : Math.floor(i / 16) * 6) * 86400000 + (i % 16) * 60000).toISOString();
    let releasePage;
    const delayed = new Promise(resolve => { releasePage = resolve; });
    const messages = Array.from({ length: 240 }, (_, i) => ({
      id: 'm'+i, thread_id: 'a', sender: i % 2 ? 'user' : 'agent', origin: i % 2 ? 'session' : 'token',
      format: 'markdown', body: 'Review search results for build ' + (i + 312) + '.', created_at: at(i), meta: {}, attachments: [],
    }));
    [
      'What changed in the ranking?',
      'Exact title matches come first. If two results have the same score, the newer one wins.',
      'What happens with short queries?',
      'Two-letter searches take **30 ms**, down from 85 ms. The index fits in memory.',
      'Can we keep the current filters?',
      'Yes. Search includes the archive, and you can narrow it by thread status.',
      'Let’s check the phone layout.',
      'The search box stays above the results, even with a pending question.',
      'And on a tablet?',
      'In landscape, the two columns stay visible.',
    ].forEach((body, i) => { messages[77+i].body = body; });
    messages[79].body = '> Try short queries.\n\nWhat happens with short queries?';
    messages[79].meta = { 'finalechat.reply_to': 'm78' };
    messages[81].origin = 'token';
    if (name === 'tablet') messages[80].body += '\n\nThe cache is rebuilt when you reopen the app.';
    if (name === 'desktop') {
      messages[50].body = 'Search the archive and narrow the results by project, author or thread status. '.repeat(10);
    }
    for (const i of [66, 70, 76, 78, 80, 82, 84, 86]) {
      messages[i].meta = { kind:'relay_report', agent:'Codex' };
    }
    for (const i of [76, 82, 86]) messages[i].meta.mid_turn = true;
    messages[80].meta.duration_ms = 183000;
    messages[84].meta.interrupted = true;
    messages[239].body = 'Ready for the final review.';
    // Ordinary messages and compact reports share the Important index.
    for (const i of [74, 78, 80]) messages[i].importance = 'important';
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = data => route.fulfill({ json: data });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 0 }, features: [] });
      if (p === '/threads') return json({ threads: [project, review] });
      if (p === '/threads/b') return json({ thread: review });
      if (p === '/threads/b/messages') return json({ messages: [{ ...messages[0], id: 'review', thread_id: 'b', body: review.preview }], has_more: false });
      if (p === '/threads/a') {
        if (delayThread) { requested(); await resumeThread; }
        return json({ thread: project });
      }
      if (p === '/threads/a/read') {
        readCount++;
        project.unread_count = 0;
        project.last_read_at = ago(0);
        return json({ thread: project });
      }
      if (p === '/counts') return json({ counts: { unread_threads: 0, pending_questions: 0 } });
      if (p === '/saved-messages') return json({ messages: [{
        ...messages[211], title: project.title, agent: project.agent, filenames: [], preview: messages[211].body, saved_at: ago(3),
      }] });
      if (p === '/messages/m211') return json({ message: messages[211] });
      if (p === '/threads/a/messages') {
        const after = url.searchParams.get('after');
        if (after) return json({ messages: messages.slice(messages.findIndex(m => m.id === after) + 1), has_more: false });
        const before = url.searchParams.get('before');
        if (before === 'm40' && name === 'phone') await delayed;
        const end = before ? messages.findIndex(m => m.id === before) : messages.length;
        const limit = Number(url.searchParams.get('limit')) || 100;
        if (before) {
          earlierRequests.push(limit);
          if (failEarlier) return route.fulfill({ status: 503, json: { error: { message: 'Try again.' } } });
        }
        return json({ messages: messages.slice(Math.max(0, end - limit), end), has_more: end > limit });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const anchor = page.locator('#message-m77');
    const position = (row = anchor) => row.evaluate(el => el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom);
    await page.goto(base + '/t/a');
    const rotate = async check => {
      for (const viewport of [{ width, height: 460 }, { width: height, height: width }, { width, height }]) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await check();
      }
    };
    if (name === 'phone') {
      await page.locator('#message-m239').waitFor();
      const draft = page.locator('.composer textarea');
      await draft.fill('Keep the previous ranking\nbehind a flag.');
      const atEnd = () => page.waitForFunction(() => {
        const root = document.scrollingElement;
        return Math.abs(root.scrollHeight - root.clientHeight - root.scrollTop) < 2;
      });
      await atEnd();
      await capture('before-keyboard');
      await rotate(atEnd);
      assert.ok(await draft.evaluate(el => document.activeElement === el));
      await draft.fill('');
    }
    await button('Load earlier messages').click();
    await anchor.waitFor();
    await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await button('Jump to latest').waitFor();
    const event = (type, data) => page.evaluate(([type, data]) => {
      window.stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
    }, [type, data]);
    const prompts = page.getByRole('navigation', { name: 'Jump to your messages' });
    // The first update is rarely the answer in a long agent session.
    await event('message.created', { message: {
      ...messages[76], id: 'progress', created_at: new Date(Date.parse(at(79)) + 5000).toISOString(),
      body: 'I will run a small benchmark.',
    } });
    await page.locator('#message-progress').waitFor();
    if (name === 'desktop') {
      const tick = id => prompts.locator('button[value="m' + id + '"]');
      const preview = prompts.locator('.prompt-preview');
      await prompts.locator('[aria-current][value="m77"]').waitFor();
      const reading = await page.evaluate(() => scrollY);
      assert.ok((await prompts.boundingBox()).x >= await page.locator('.messages').evaluate(el => el.getBoundingClientRect().right));
      await tick(79).hover();
      await preview.getByText('What happens with short queries?', { exact: true }).waitFor();
      assert.match(await preview.innerText(), /Two-letter searches take 30 ms/);
      await preview.getByText('Final · 3m').waitFor();
      assert.equal(await prompts.locator('[data-important]').count(), 3);
      await capture('prompt-preview');
      await tick(81).hover();
      await preview.getByText('Terminal').waitFor();
      await preview.getByText('Progress', { exact: true }).waitFor();
      await tick(83).hover();
      await preview.getByText('Stopped', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => scrollY), reading);
      await tick(79).hover();
      const answer = preview.getByRole('button', { name: /Two-letter searches/ });
      const rect = await answer.boundingBox();
      await page.mouse.move(rect.x + rect.width - 9, rect.y + rect.height / 2, { steps: 48 });
      assert.ok(await answer.evaluate(el => el.matches(':hover')), 'crossing from a marker into the reply keeps it open');
      await capture('prompt-answer');
      await answer.click();
      await page.locator('#message-m80:focus').waitFor();
      assert.ok(Math.abs(await position(page.locator('#message-m80')) - 12) < 2);
      await tick(77).press('Shift+Enter');
      await page.locator('#message-m78:focus').waitFor();
      await tick(79).hover();
      await preview.getByRole('button', { name: 'What happens with short queries?' }).click();
      await page.locator('#message-m79:focus').waitFor();
      await tick(81).hover();
      await tick(81).click();
      await prompts.locator('[aria-current][value="m81"]').waitFor();
      assert.ok(Math.abs(await position(page.locator('#message-m81')) - 12) < 2);
      assert.equal(await preview.count(), 0);

      // Keep the pointer still. Scrolling the index under it must not
      // steal preview focus from the keyboard or move the conversation.
      const afterClick = await page.evaluate(() => scrollY);
      await tick(81).press('Home');
      await preview.getByText(messages[41].body).waitFor();
      await page.keyboard.press('ArrowDown');
      await preview.getByText(messages[43].body).waitFor();
      await page.keyboard.press('End');
      await preview.getByText(messages[239].body).waitFor();
      await page.keyboard.press('Escape');
      await preview.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => scrollY), afterClick);
      await tick(77).press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'message-m77');
      await page.mouse.move(1, 1);
    } else {
      assert.equal(await prompts.count(), 0);
      const find = button('Find in thread');
      const skim = page.locator('.prompt-skim');
      const box = await find.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const cdp = engine === 'chromium' && await page.context().newCDPSession(page);
      const touch = (type, dx = 0, dy = 0) => cdp ? cdp.send('Input.dispatchTouchEvent', {
        type: { down:'touchStart', move:'touchMove', up:'touchEnd', cancel:'touchCancel' }[type],
        touchPoints: type === 'down' || type === 'move' ? [{ x:x+dx, y:y+dy }] : [],
      }) : find.dispatchEvent('pointer' + type, {
        pointerType:'touch', pointerId:3, isPrimary:true, button:0, clientX:x+dx, clientY:y+dy,
      });
      const hold = async () => {
        await touch('down');
        await skim.waitFor();
      };
      const reading = await page.evaluate(() => scrollY);
      await page.evaluate(() => Object.defineProperty(visualViewport, 'height', { configurable: true, value: 244 }));
      await hold();
      const visible = await skim.locator('.skim-scale').boundingBox();
      assert.ok(visible.y + visible.height <= 244);
      await touch('move', 0, visible.y - y + visible.height * .805);
      await skim.getByText('Final · 3m').waitFor();
      await capture('skim-keyboard');
      const compact = await skim.locator('.prompt-preview').boundingBox();
      assert.ok(compact.y >= 0 && compact.y + compact.height <= 244);
      await touch('move', -90, 80);
      await skim.getByText('Release to cancel').waitFor();
      await touch('up', -90, 80);
      await page.evaluate(() => { delete visualViewport.height; });
      assert.equal(await page.evaluate(() => scrollY), reading);
      await hold();
      await touch('up');
      await page.getByRole('dialog', { name: 'Jump to' }).waitFor();
      await button('Close index').click();
      await page.waitForFunction(() => document.body.style.position !== 'fixed');
      await touch('down');
      // The event for restoring the index's old page position can
      // arrive after a second gesture has started.
      await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
      await skim.waitFor();
      const scale = await skim.locator('.skim-scale').boundingBox();
      const dy = scale.y - y + scale.height * .805;
      await touch('move', 0, dy);
      await skim.getByText('What happens with short queries?').waitFor();
      assert.match(await skim.innerText(), /Two-letter searches take 30 ms/);
      assert.equal(await skim.locator('.skim-scale i').count(), 3);
      await capture('skim');
      await touch('move', 65, dy);
      await skim.getByText('Fine adjustment').waitFor();
      await touch('move', 65, dy + 32);
      await skim.getByText('What changed in the ranking?').waitFor();
      // A prompt mirrored from the terminal while the thumb is down
      // must not shift the position of any existing prompt.
      await event('message.created', { message: {
        ...messages[81], id: 'live', created_at: ago(1), body: 'Check the tablet as well.',
      } });
      await page.locator('#message-live').waitFor();
      await skim.getByText('What changed in the ranking?').waitFor();
      await touch('up', 65, dy + 32);
      await page.locator('#message-m77:focus').waitFor();
      assert.ok(Math.abs(12 - await position()) < 2);
      await hold();
      await event('message.deleted', { thread: project, message_id: 'live' });
      await skim.waitFor({ state: 'hidden' });
      await touch('cancel');
      await find.tap();
      await button('Close search').tap();
      await page.waitForFunction(() => !document.querySelector('.thread-find'));
      await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    }
    await event('message.deleted', { thread: project, message_id: 'progress' });
    await page.locator('#message-progress').waitFor({ state: 'detached' });
    const offset = await position();
    await capture('reading');
    if (name === 'phone') {
      await rotate(async () => assert.ok(Math.abs(offset - await position()) < 2, 'kept the first visible message'));
    }
    if (name === 'tablet') {
      for (const label of ['Show thread list', 'Hide thread list']) {
        await button(label).tap();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(Math.abs(offset - await position()) < 2, label + ' preserved the visible row');
        if (label === 'Show thread list') await capture('docked');
      }
    }
    if (name === 'desktop') {
      const divider = page.getByRole('separator', { name: 'Thread list width' });
      const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const before = await page.evaluate(() => scrollY);
      await divider.press('End');
      await settle();
      assert.ok(await page.evaluate(() => scrollY) > before + 20, 'the earlier paragraph wrapped');
      assert.ok(Math.abs(offset - await position()) < 2, 'the visible message stayed in place');
      await button('Hide thread list').click();
      await settle();
      assert.ok(Math.abs(offset - await position()) < 2);
      await button('Show thread list').click();
      await settle();
      assert.ok(Math.abs(offset - await position()) < 2);
      await divider.press('Enter');
      await settle();
      assert.ok(Math.abs(offset - await position()) < 2, 'resetting the divider also keeps the same message');

      // A real window resize reflows earlier messages before it notifies
      // the app. Exercise that path with and without the right-hand reader.
      const resize = async w => {
        await page.setViewportSize({ width: w, height });
        await settle();
        assert.ok(Math.abs(offset - await position()) < 2, 'kept the first visible row at ' + w);
      };
      await resize(960);
      await resize(width);
      const other = page.locator('[data-preview-thread="b"]');
      await other.press('Shift+Space');
      await page.locator('.pinned-preview .preview-read').click();
      const reader = page.locator('.pinned-reader .result-reader');
      await reader.getByText(review.preview).waitFor();
      const draft = page.locator('.composer textarea');
      await draft.fill('Compare both versions.');
      for (const w of [1280, 1140, 1440, 1680, width]) {
        await resize(w);
        assert.equal(await page.getByRole('dialog').count(), 0, 'no surprise modal on resize');
        assert.equal(await reader.isVisible(), w >= 1280);
        assert.ok(await draft.evaluate(el => document.activeElement === el), 'typing keeps focus');
        if (w === 1440) await capture('beside');
      }
      await reader.getByRole('button', { name: 'Close reader' }).click();
      await other.press('Shift+Space');
      await settle();
      assert.equal(await draft.inputValue(), 'Compare both versions.');
      await draft.fill('');
      assert.ok(Math.abs(offset - await position()) < 2);
    }
    // The keyboard shortcut works without finding the Back button first.
    // Editor navigation and an open sheet keep their normal behavior.
    const switcher = page.getByRole('dialog', { name: 'Switch threads' });
    const filter = switcher.getByRole('searchbox', { name: 'Filter threads' });
    await button('Thread options').press('Alt+ArrowDown');
    await filter.waitFor();
    assert.ok(await filter.evaluate(el => el === document.activeElement));
    await switcher.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const beforeFilter = await filter.boundingBox();
    assert.ok((await switcher.boundingBox()).height < 500, 'short list should fit its contents');
    await page.keyboard.type('checkout');
    assert.ok(Math.abs((await filter.boundingBox()).y - beforeFilter.y) < 1, 'the search field moved while filtering');
    await page.keyboard.press('Enter');
    await page.locator('#message-review').waitFor();
    assert.equal(await prompts.count(), 0, 'no index on a short thread');
    const editor = page.locator('.composer textarea');
    await editor.fill('Please check the tablet too.');
    await editor.press('Alt+ArrowDown');
    assert.equal(await switcher.count(), 0);
    await button('Thread options').press('Alt+ArrowDown');
    await switcher.getByRole('heading', {name:/Previous thread/}).waitFor();
    assert.equal(await switcher.locator('a[href="/t/a"]').count(), 1);
    assert.equal(await switcher.locator('.sidebar-row').first().getAttribute('href'), '/t/a');
    assert.match(await switcher.locator('.sidebar-row').first().innerText(), /Resume · What changed in the ranking/);
    await capture('switch-back');
    await page.keyboard.press('Enter');
    await anchor.waitFor();
    await button('Jump to latest').waitFor();
    assert.ok(Math.abs(offset - await position()) < 2, 'switching restores a paged-in message');
    assert.equal(await page.evaluate(() => !!document.activeViewTransition), false, 'switching should leave toolbar controls available immediately');
    await capture('resumed');
    await button('Thread options').click();
    await page.keyboard.press('Alt+ArrowDown');
    assert.equal(await switcher.count(), 0);
    await button('Switch threads').click();
    await switcher.getByText('Draft ·').waitFor();
    await capture('switch-draft');
    await switcher.locator('a[href="/t/b"]').click();
    await page.locator('#message-review').waitFor();
    assert.equal(await editor.inputValue(), 'Please check the tablet too.');
    await editor.fill('');
    await button('Thread options').click();
    await button('Switch threads').click();
    await switcher.locator('a[href="/t/a"]').click();
    await anchor.waitFor();
    await button('Jump to latest').waitFor();
    await page.evaluate(() => document.activeViewTransition?.finished);
    assert.ok(Math.abs(offset - await position()) < 2, 'selecting the previous thread restores the same reading position');
    const outline = async () => {
      await button('Thread options').click();
      await button('Jump to…').click();
    };
    const picker = async () => {
      await outline();
      await page.getByRole('button', {name:/^Days /}).click();
    };
    const index = page.locator('.index-messages');
    await outline();
    await index.waitFor();
    assert.ok(await index.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.match(await index.locator('[aria-current]').innerText(), /What changed in the ranking/);
    assert.doesNotMatch(await index.innerText(), /Try short queries/);
    assert.equal(await index.locator('[aria-label=Terminal]').count(), 1);
    await capture('outline');
    const replies = page.getByRole('checkbox', { name: 'Show replies' });
    const pin = index.locator('button[aria-current]');
    const pinTop = (await pin.boundingBox()).y;
    await replies.check();
    const direct = index.locator('.index-reply').filter({ hasText: 'Two-letter searches take 30 ms' });
    await direct.waitFor();
    assert.ok(Math.abs((await pin.boundingBox()).y - pinTop) < 2);
    assert.ok(await index.evaluate(el => el.scrollWidth <= el.clientWidth));
    await capture('paired');
    const away = index.getByText(messages[143].body, { exact: true }).locator('..');
    await away.evaluate(el => el.parentElement.scrollTop = el.offsetTop - 28);
    const awayTop = (await away.boundingBox()).y;
    await replies.uncheck();
    assert.ok(Math.abs((await away.boundingBox()).y - awayTop) < 2, 'collapsing replies keeps the first full prompt in place');
    await replies.check();
    assert.ok(Math.abs((await away.boundingBox()).y - awayTop) < 2);
    await direct.click();
    await page.locator('#message-m80:focus').waitFor();
    assert.ok(Math.abs(12 - await position(page.locator('#message-m80'))) < 2);
    await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await outline();
    await replies.waitFor();
    assert.equal(await replies.isChecked(), false);
    await button('Important 3').click();
    assert.equal(await index.locator('button').count(), 3);
    assert.equal(await index.locator('button[aria-current] span').innerText(), messages[74].body);
    assert.match(await index.locator('button').first().innerText(), /Two-letter searches take 30 ms/);
    assert.ok(await page.locator('.index-sections').evaluate(el => el.scrollWidth <= el.clientWidth));
    await capture('important');
    await index.locator('button[aria-current]').click();
    await page.locator('#message-m74:focus').waitFor();
    await outline();
    const chosen = index.getByText('What happens with short queries?', {exact:true});
    await chosen.click();
    const target = page.locator('#message-m79:focus');
    await target.waitFor();
    assert.ok(Math.abs(12 - await position(target)) < 2);
    await capture('outline-arrival');
    await outline();
    await page.getByRole('button',{name:/^Your messages /}).press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    const currentReport = index.locator('[aria-current]');
    await currentReport.waitFor();
    assert.ok(await currentReport.evaluate(el => el === document.activeElement));
    assert.match(await currentReport.innerText(), /Exact title matches/);
    assert.equal(await index.locator('button').count(), 8);
    await capture('reports');
    const finals = page.getByRole('checkbox', { name: 'Final only · 5' });
    await finals.press('Space');
    assert.equal(await index.locator('button').count(), 5);
    assert.doesNotMatch(await index.innerText(), /two columns stay visible/);
    await index.getByText('3m', { exact: true }).waitFor();
    await index.getByText('Stopped', { exact: true }).waitFor();
    assert.match(await currentReport.innerText(), /Exact title matches/);
    await capture('finals');
    await finals.uncheck();
    assert.equal(await index.locator('button').count(), 8);
    await finals.check();
    await currentReport.focus();
    await currentReport.press('ArrowUp');
    assert.match(await index.locator('button:focus').innerText(), /Two-letter searches/);
    await page.keyboard.press('Enter');
    const report = page.locator('#message-m80:focus');
    await report.waitFor();
    // The index expands a longer report, and takes us straight to a
    // complete short one without toggling or duplicating the paragraph.
    if (name === 'tablet') await report.locator('.report-body').getByText('The cache is rebuilt').waitFor();
    else assert.equal(await report.locator('.report-toggle').count(), 0);
    assert.equal(await report.locator('.body strong').innerText(), '30 ms');
    assert.ok(Math.abs(12 - await position(report)) < 2);
    await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await picker();
    const selectedDay = page.locator('.day-list [aria-current] time');
    assert.equal(await selectedDay.getAttribute('datetime'), at(64));
    await capture('days');
    await button('Load earlier').click();
    if (name === 'phone') {
      await page.keyboard.press('Escape');
      await page.locator('.day-list').waitFor({ state: 'detached' });
      releasePage();
    }
    await page.locator('#message-m0').waitFor();
    if (name !== 'phone') {
      assert.equal(await selectedDay.getAttribute('datetime'), at(64), 'adding older dates preserves the active day');
      assert.equal(await page.locator('.day-list button').count(), 15);
      await button('Close index').click();
    }
    await page.waitForFunction(() => document.body.style.position !== 'fixed');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(Math.abs(offset - await position()) < 2, 'earlier pages preserve the original line');
    const jump = async i => {
      await picker();
      const day = page.locator(`.day-list time[datetime="${at(i)}"]`);
      await day.click();
      const divider = page.locator(`[data-thread-day="${at(i)}"]:focus`);
      await divider.waitFor();
      assert.ok(Math.abs(12 - await position(divider)) < 2, 'date clears the header');
      return divider;
    };
    const first = await jump(0);
    assert.ok((await first.textContent()).includes(String(new Date(at(0)).getFullYear())));
    await first.click();
    await page.getByRole('dialog', {name:'Jump to'}).waitFor();
    await button('Close index').click();
    await jump(176);
    await capture('day-jump');
    await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await button('Jump to latest').waitFor();
    const visitSaved = async () => {
      await button('Thread options').click();
      await button('Saved messages').click();
      await page.locator('.saved-entry').waitFor();
    };
    const next = { ...messages[238], id: 'm240', created_at: ago(2), body: 'The mobile review is ready.' };
    await visitSaved();
    // Visiting a bookmark in the very same conversation must place the
    // linked message, then Back twice must get the original page back.
    await page.locator('.saved-entry').click();
    await page.locator('#message-m211:focus').waitFor();
    await button('Back').click();
    await page.locator('.saved-entry').waitFor();
    if (name === 'tablet') await page.setViewportSize({ width: height, height: width });
    messages.push(next);
    if (name !== 'phone') await event('message.created', { message: next });
    await button('Back').click();
    const latest = button('Read 1 new message');
    await latest.waitFor();
    await capture('returned');
    assert.ok(Math.abs(offset - await position()) < 2, name + ' returns to the same line');
    await latest.click();
    await button('Jump to latest').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.thread-jump').count(), 0);
    await anchor.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
    await button('Jump to latest').waitFor();

    // A deleted anchor can fall back to its surviving neighbor.
    const neighbor = page.locator('#message-m78');
    const neighborOffset = await position(neighbor);
    await visitSaved();
    await event('message.deleted', { thread: project, message_id: 'm77' });
    await page.goBack();
    await button('Jump to latest').waitFor();
    assert.equal(await anchor.count(), 0);
    assert.ok(Math.abs(neighborOffset - await position(neighbor)) < 2, 'neighbor held on browser Back');

    // Opening the thread from the inbox starts a different history entry.
    await button('Back').click();
    await page.locator('a[href="/t/a"]').first().click();
    await page.locator('#message-m240').waitFor();
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight - scrollY < 5);
    // Reopen a cached conversation after missing a batch of updates.
    // If the read POST races ahead of the new page, the old boundary
    // disappears from the response and the reader skips the batch.
    await button('Back').click();
    await page.waitForURL(base + '/');
    const reopen = page.locator('a[href="/t/a"]').first();
    await reopen.waitFor();
    const cutoff = Date.now() - 60000;
    const batch = Array.from({ length: 28 }, (_, n) => ({
      ...next, id: 'arrival-' + n, created_at: new Date(cutoff + 1000 * (n + 1)).toISOString(),
      body: [
        'I finished the first pass on tablet search.',
        'Search now keeps your filters when you go back.',
        'If you switch conversations, the search field stays out of the way.',
        'I checked the keyboard shortcuts too.',
        'Arrow keys move through results. Escape clears the field.',
        'I found a layout issue at 320 pixels.',
        'The title now wraps onto a second line before it truncates.',
        'I checked both themes, including high contrast.',
        'Long project names still fit.',
      ][n] || 'Reviewing the remaining layouts for build ' + (n + 500) + '.',
    }));
    // Marking unread puts the boundary a microsecond before the target.
    // A string comparison would put the shorter timestamp after the first message.
    const markerTime = batch[0].created_at;
    batch[0].created_at = markerTime.replace('Z', '001Z');
    messages.push(...batch);
    Object.assign(project, { unread_count: batch.length, last_read_at: markerTime,
      last_activity_at: batch.at(-1).created_at, activity: { kind: 'working', text: 'Checking the desktop layout',
        at: ago(0), since: ago(0), expires_at: ago(-5) } });
    await event('thread.updated', { thread: project });
    await page.locator('.thread-page').waitFor({ state: 'detached' });
    delayThread = true;
    await reopen.click();
    await requestedThread;
    await page.locator('#message-m240').waitFor();
    // New events can reach this tab before the page containing them.
    if (name !== 'phone') {
      await event('message.created', { message: batch.at(-1) });
      await page.locator('#message-arrival-27').waitFor();
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const premature = readCount;
    releaseThread();
    await page.locator('#message-arrival-0').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await capture('unread');
    assert.equal(premature, 0, 'do not mark stale content as read');
    const divider = page.locator('.new-divider');
    await divider.waitFor();
    assert.equal(await divider.textContent(), '28 new messages');
    assert.ok(await divider.evaluate(el => Boolean(el.compareDocumentPosition(document.getElementById('message-arrival-0')) & Node.DOCUMENT_POSITION_FOLLOWING)));
    assert.ok(Math.abs(await position(divider) - 12) < 2, 'show the first unread update even with live activity');
    assert.equal(readCount, 1);
    // A backlog spans multiple pages, including one mirrored user message.
    earlierRequests.length = 0;
    delayThread = false;
    const total = name === 'desktop' ? 341 : 168;
    const updates = Array.from({ length: total + 1 }, (_, i) => ({
      ...next, id: 'update-' + i, sender: i === 18 ? 'user' : 'agent',
      created_at: new Date(cutoff + 30000 + 60 * i).toISOString(),
      body: [
        'I tested the search changes on mobile, tablet and desktop.',
        'The first thing I checked was the reading position.',
        'Back returns you to the same message, even after a rotation.',
        'I also checked a long conversation with 200 updates.',
        'The latest messages loaded first. I’ll check the earlier ones next.',
      ][i] || batch[i % batch.length].body,
    }));
    project.last_read_at = messages.at(-1).created_at;
    project.unread_count = total;
    project.last_activity_at = updates.at(-1).created_at;
    messages.push(...updates);
    await page.reload();
    await page.locator('#message-update-' + total).waitFor();
    const more = button('Show earlier updates');
    const marker = page.locator('.unread-start');
    await more.waitFor();
    assert.equal(await page.locator('.new-divider').innerText(), ('Latest 100 of ' + total + ' new messages').toUpperCase());
    await capture('backlog');
    assert.deepEqual(earlierRequests, [], 'no eager history downloads');
    if (name === 'phone') {
      failEarlier = true;
      await more.click();
      await page.getByText('Could not load older messages', { exact: true }).waitFor();
      assert.ok(await more.isEnabled());
      failEarlier = false;
    }
    await more.click();
    if (name === 'desktop') {
      await page.locator('#message-update-42').waitFor();
      await page.waitForFunction(() => document.activeElement === document.querySelector('.unread-start button'));
      assert.equal(await page.locator('.new-divider').textContent(), 'Latest 300 of 341 new messages');
      assert.ok(Math.abs(await position(marker) - 12) < 2);
      await capture('backlog-middle');
      await more.press('Enter');
      assert.deepEqual(earlierRequests.slice(0, 1), [200]);
    }
    await page.locator('#message-update-0').waitFor();
    await page.locator('.unread-start:focus').waitFor();
    assert.equal(await page.locator('.new-divider').textContent(), total + ' new messages');
    assert.equal(await more.count(), 0);
    assert.ok(Math.abs(await position(marker) - 12) < 2);
    assert.ok((await position(page.locator('#message-update-0'))) > 12);
    await capture('backlog-first');
    if (name === 'desktop') {
      // Switch from deep in the backlog to a one-message thread. Taking a
      // snapshot of the document here can briefly erase both desktop panes.
      const sidebar = page.getByRole('navigation', { name: 'Thread list' });
      const current = sidebar.locator('a[aria-current="page"]');
      await page.evaluate(() => {
        window.rootSnapshots = 0;
        if (!document.startViewTransition) return;
        const original = document.startViewTransition.bind(document);
        document.startViewTransition = fn => { window.rootSnapshots++; return original(fn); };
      });
      await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      assert.ok(await page.evaluate(() => scrollY > innerHeight * 5));
      let resume;
      const paused = new Promise(resolve => { resume = resolve; });
      await page.route('**/api/v1/threads/b/messages*', async route => {
        await paused;
        await route.fallback();
      });
      await sidebar.locator('a[href="/t/b"]').click();
      await page.locator('.thread-loading').waitFor();
      assert.equal(await current.getAttribute('href'), '/t/b');
      assert.ok(await current.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.left + 8, box.top + 8));
      }), 'thread list stays interactive during a slow load');
      resume();
      await page.locator('#message-review').waitFor();
      assert.equal(await page.evaluate(() => scrollY), 0);
      await page.goBack();
      await page.locator('#message-update-' + total).waitFor();
      await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight - scrollY < 5);
      assert.equal(await current.getAttribute('href'), '/t/a');
      await page.goForward();
      await page.locator('#message-review').waitFor();
      assert.equal(await page.evaluate(() => window.rootSnapshots), 0);
      await capture('sidebar-return');

      // Switching between filtered results should preserve both scroll
      // containers, including a row outside the newest page of messages.
      const a = sidebar.locator('a[href="/t/a"]');
      const b = sidebar.locator('a[href="/t/b"]');
      project.activity = null;
      await a.click();
      await button('Load earlier messages').click();
      const earlier = page.locator('#message-update-180');
      await earlier.waitFor();
      for (let n = 0; n < 35; n++) {
        await event('thread.updated', { thread: thread('review-' + n, 'Review ' + n, {
          last_activity_at: ago(-2), preview: n % 2 ? 'All checks passed.' : '',
        }) });
      }
      const density = sidebar.getByRole('button', { name: 'Compact inbox and sidebar' });
      const quiet = sidebar.locator('a[href="/t/review-0"]');
      const detailed = sidebar.locator('a[href="/t/review-1"]');
      assert.ok((await quiet.boundingBox()).height < (await detailed.boundingBox()).height);
      const anchorRow = await sidebar.locator('.sidebar-list').evaluate(list => {
        list.scrollTop = 160;
        const top = list.getBoundingClientRect().top;
        const row = [...list.querySelectorAll('.sidebar-row')].find(a => a.getBoundingClientRect().bottom > top);
        return { href: row.getAttribute('href'), y: row.getBoundingClientRect().y };
      });
      await density.click();
      assert.equal(await page.evaluate(() => localStorage.getItem('fc.inboxDensity')), 'Compact');
      assert.equal((await quiet.boundingBox()).height, (await detailed.boundingBox()).height);
      assert.ok(Math.abs((await sidebar.locator('a[href="' + anchorRow.href + '"]').boundingBox()).y - anchorRow.y) < 2);
      await capture('compact-rows');
      await density.click();
      assert.equal(await density.getAttribute('aria-pressed'), 'false');
      await sidebar.getByRole('searchbox').fill('e');
      await a.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const listTop = () => sidebar.locator('.sidebar-list').evaluate(el => el.scrollTop);
      const listOffset = await listTop();
      assert.ok(listOffset > 0);
      await earlier.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top -
        document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom - 10));
      await button('Jump to latest').waitFor();
      const top = await position(earlier);
      await b.click();
      await page.locator('#message-review').waitFor();
      assert.equal(await listTop(), listOffset);
      assert.match(await a.innerText(), /Resume ·/);
      await a.click();
      await button('Jump to latest').waitFor();
      assert.ok(Math.abs(await position(earlier) - top) < 2);
      assert.equal(await listTop(), listOffset);
      // An unread update must take precedence over a previous place.
      await b.click();
      await page.locator('#message-review').waitFor();
      project.last_read_at = messages.at(-2).created_at;
      project.unread_count = 1;
      await event('thread.updated', { thread: project });
      await a.locator('.unread-count').waitFor();
      assert.doesNotMatch(await a.innerText(), /Resume ·/);
      await a.click();
      await page.locator('.new-divider').waitFor();
      assert.equal(await earlier.count(), 0);

      // A transition on first entry can eat the first sidebar click
      // even though the new row is visible. Use real coordinates:
      // locator.click() retries until the snapshot has gone away.
      await sidebar.getByRole('link', { name: 'Open inbox' }).click();
      await page.locator('a.thread-row[href="/t/a"]').click();
      await b.waitFor();
      const box = await b.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.locator('#message-review').waitFor();
      assert.equal(await page.evaluate(() => window.rootSnapshots), 0, 'the inbox and sidebar are immediately interactive');
      await capture('first-click');
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS reading position, day picker, delayed history, saved deep links, rotation, catch-up, deletions and fresh visits");
} finally {
  await browser.close();
  await server.close();
}
