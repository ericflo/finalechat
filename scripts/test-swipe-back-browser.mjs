#!/usr/bin/env node
// Right reveals the inbox outside images and dialogs. Left on agent messages quotes.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-swipe-back';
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
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['transcript', 820, 1180], ['landscape', 1366, 1024], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    if (name === 'transcript') await page.addInitScript(() => localStorage.setItem('fc.chatLayout', 'Transcript'));
    const samples = [
      ['Release checklist', 'All builds passed. Review the screenshots before publishing.'],
      ['Search ranking', 'Exact title matches now appear first.'],
      ['Account settings', 'Phone layout ready for review.'],
      ['Table reader', 'Swipe across a wide table to see the remaining columns.'],
      ['Design review', 'Try a two-column layout on tablets.'],
      ['Photo library', 'All twelve thumbnails are ready.'],
      ['App store screenshots', 'The phone and tablet versions are ready.'],
      ['Flight planner', 'New non-stop routes are available.'],
      ['Inbox shortcuts', 'Arrow keys now move between actions.'],
      ['Cloud sync', 'All files are up to date.'],
      ['Project notes', 'Draft saved locally.'],
      ['Build status', '97 tests passed in three browsers.'],
    ];
    const threads = Array.from({length: 48}, (_, i) => {
      const [title, preview] = samples[i % samples.length];
      return thread(String(i), title, { preview, last_activity_at: ago(i+1), unread_count: i % 4 === 1 ? 2 : 0 });
    });
    const id = '16';
    const project = threads[Number(id)];
    const words = [
      'How does the layout look on smaller devices?',
      'The phone now fits six conversations on the first screen. You can still see which sessions need your attention.',
      'What about the tablet?',
      'I moved the latest update next to the title. At 820 pixels wide the list shows 19 sessions.',
      'Can we keep horizontal scrolling in the report?',
      '\x60\x60\x60sh\n' + 'npm run test -- --browser=chromium --viewport=phone '.repeat(4) + '\n\x60\x60\x60',
      'Will this work in dark mode too?',
      'Yes. The colors follow your system settings, and you can choose a different accent in Appearance.',
    ];
    // Leave enough history below m33 to test Forward while reading, even
    // on a tablet when the following progress updates fit in a few rows.
    const messages = Array.from({length: 52}, (_, i) => ({
      id: 'm'+i, thread_id: id, sender: i % 2 ? 'agent' : 'user', origin: i % 2 ? 'token' : 'session',
      format: 'markdown', body: words[i % words.length], created_at: ago(55-i), meta: {}, attachments: [],
    }));
    messages[27].attachments = ['before', 'after'].map(label => ({
      id: label, thread_id: id, message_id: 'm27', kind: 'image', filename: label + '.jpg',
      width: 1200, height: 630, size: 62461, url: '/og.jpg?image=' + label,
    }));
    const progress = { kind: 'relay_report', agent: 'codex', mid_turn: true };
    for (const i of [34, 35, 36, 37, 38, 39]) {
      Object.assign(messages[i], { sender: 'agent', origin: 'token', meta: progress });
    }
    messages[34].body = 'I’m checking portrait and landscape.';
    messages[35].body = 'At **820 pixels** the list shows 19 sessions. I moved the latest update next to the [title](/settings).';
    messages[36].meta = { ...progress, agent: 'claude' };
    messages[36].body = 'The list fits on a smaller tablet too.';
    messages[37].meta = { kind: 'relay_report', agent: 'codex', duration_ms: 128000, tools: 5 };
    messages[37].body = 'The tablet pass is complete.';
    messages[38].body = 'I’ll check the other color themes.';
    messages[39].body = '**Dark mode is ready.**\n\nThe colors follow your system settings.\n\n- Choose a different accent in Appearance.\n- Try the new night theme.';
    let questions = [];
    const requests = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      requests.push(p);
      const json = data => route.fulfill({ json: data });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 12 }, features: [] });
      if (p === '/questions' || p.endsWith('/questions')) return json({questions});
      if (p === '/threads') return json({ threads });
      if (p === '/saved-messages') return json({messages: [{
        ...messages[33], title: project.title, agent: project.agent, filenames: [], preview: messages[33].body, saved_at: ago(10),
      }]});
      if (p === '/messages/m33') return json({message: messages[33]});
      if (p === '/threads/' + id || p.endsWith('/read')) return json({ thread: project });
      if (p.endsWith('/messages')) return json({messages, has_more: false});
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file });
      console.log(file);
    };
    await page.goto(base + '/');
    const link = page.locator('#root .inbox a.thread-row[href="/t/16"]');
    await link.evaluate(el => el.scrollIntoView({block:'center'}));
    const top = (await link.boundingBox()).y;
    if (name === 'phone' || name === 'tablet') {
      // Tap as soon as Back is drawn. Locator.tap would wait for the
      // transition overlay to release pointer events, masking a lost tap.
      await link.tap();
      const back = page.getByRole('button', { name: 'Back', exact: true });
      await back.waitFor();
      const rect = await back.boundingBox();
      await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await link.waitFor();
      assert.ok(Math.abs((await link.boundingBox()).y - top) < 2, 'immediate Back returns to the correct list position');
    }
    await link.click();
    const row = page.locator('#message-m33 .body');
    await row.waitFor();
    await page.waitForTimeout(350);
    await row.evaluate(el => el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(160);
    const cdp = engine === 'chromium' && name !== 'desktop' && await page.context().newCDPSession(page);
    const x = 8;
    const y = Math.round(height / 2);
    const surface = page.locator('.messages');
    const field = page.locator('.composer textarea');
    const send = (type, clientX, clientY = y, target = surface) => cdp ? cdp.send('Input.dispatchTouchEvent', {
      type: {pointerdown:'touchStart', pointermove:'touchMove', pointerup:'touchEnd', pointercancel:'touchCancel'}[type],
      touchPoints: ['pointerup','pointercancel'].includes(type) ? [] : [{ x:clientX,y:clientY }],
    }) : target.dispatchEvent(type, {pointerId:1, pointerType:name === 'desktop' ? 'mouse' : 'touch', isPrimary:true, clientX, clientY, button:0});
    const drag = async (dx, start = x, at = y, target = surface) => {
      await send('pointerdown', start, at, target);
      for (let i = 1; i <= 8; i++) await send('pointermove', start + dx * i / 8, at, target);
    };
    const pointer = (type, clientX, clientY = y, options = {}) => surface.dispatchEvent(type, {
      pointerId: 1, pointerType:'touch', isPrimary:true, clientX, clientY, button:0, ...options,
    });
    const preview = page.locator('.swipe-back');
    const dist = Math.round(width * .57);
    const pullAndReturn = async (target, dx = 80) => {
      const rect = await target.boundingBox();
      const from = Math.round(rect.x + Math.min(48, rect.width / 2));
      const at = Math.round(rect.y + rect.height / 2);
      await drag(dx, from, at, target);
      await preview.waitFor();
      assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
      await send('pointermove', from + 5, at, target);
      await send('pointerup', from + 5, at, target);
      await preview.waitFor({state:'hidden'});
      assert.equal(page.url(), base + '/t/16');
      assert.equal(await page.locator('#quoted-text, [role=dialog]:visible').count(), 0);
    };
    // Touchscreens can use the desktop layout. The list and the
    // conversation remain separate gesture targets even on a wide tablet.
    if (name === 'landscape') {
      await pullAndReturn(row);
      await page.getByRole('button', {name:'Hide thread list'}).tap();
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(180);
      const box = await row.boundingBox();
      const start = Math.round(box.x + 60);
      const at = Math.round(box.y + box.height / 2);
      await drag(360, start, at, row);
      await preview.locator('.inbox').waitFor();
      await capture('message-right');
      assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
      await send('pointerup', start + 360, at, row);
      await link.waitFor();
      assert.ok(Math.abs((await link.boundingBox()).y - top) < 2);
      await page.close();
      continue;
    }
    if (cdp) {
      // Exercise the viewer inside the thread layout. Its native dialog
      // still bubbles pointer events to the same Back listener as the tiles.
      const images = page.locator('#message-m27 .att-image');
      await images.first().evaluate(el => el.scrollIntoView({block:'center'}));
      const tile = await images.first().boundingBox();
      const from = Math.round(tile.x + tile.width / 4);
      const at = Math.round(tile.y + tile.height / 2);
      await drag(dist, from, at);
      assert.ok(await preview.isHidden(), 'an inline image never pulls the inbox');
      // Release at rest so Chromium doesn't consume the next tap to stop a fling.
      await page.waitForTimeout(150);
      await send('pointerup', from + dist, at);
      await images.nth(1).tap();
      const viewer = page.getByRole('dialog', {name:'Image viewer'});
      const count = viewer.locator('.viewer-count');
      assert.equal(await count.innerText(), '2 / 2');
      // Page back, then pull again in the empty margin of the first image.
      const start = Math.round(width * .12), travel = Math.round(width * .7);
      for (const yPos of [y, 110]) {
        await drag(travel, start, yPos);
        assert.ok(await preview.isHidden(), 'only the gallery follows the touch');
        await send('pointerup', start + travel, yPos);
        await viewer.locator('.viewer-track').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
        assert.equal(await count.innerText(), '1 / 2');
        assert.equal(page.url(), base + '/t/16');
      }
      await page.keyboard.press('Escape');
      await viewer.waitFor({state:'detached'});

      const code = page.locator('#message-m21 pre');
      await code.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(150);
      await pullAndReturn(code);
      const codeBox = await code.boundingBox();
      const codeX = Math.round(codeBox.x + codeBox.width * .77);
      await drag(-150, codeX);
      await page.waitForTimeout(120);
      await send('pointerup', codeX-150);
      await page.waitForTimeout(360);
      assert.ok(await code.evaluate(el => el.scrollLeft > 0), 'overflowing code receives native horizontal scroll');
      const scrolled = await code.evaluate(el => el.scrollLeft);
      const panFrom = Math.round(codeBox.x + 85);
      await drag(72, panFrom);
      await send('pointerup', panFrom + 72);
      await page.waitForTimeout(300);
      assert.ok(await preview.isHidden());
      assert.ok(await code.evaluate(el => el.scrollLeft) < scrolled, 'a scrolled line can pan back');
      assert.equal(page.url(), base + '/t/16');
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(150);
    }
    if (name === 'tablet') {
      await page.getByRole('button', { name: 'Show thread list' }).tap();
      const list = page.locator('.thread-sidebar');
      await list.waitFor();
      const left = (await surface.boundingBox()).x + 5;
      const fixed = (await list.boundingBox()).x;
      await drag(105, left);
      await preview.waitFor();
      assert.ok(Math.abs((await list.boundingBox()).x - fixed) < 1, 'the sidebar stays put beneath the inbox');
      assert.ok(Math.abs((await surface.boundingBox()).x + 5 - left - 105) < 2, 'only the conversation follows the finger');
      await capture('docked-peek');
      await send('pointercancel', left + 105);
      await preview.waitFor({state:'hidden'});
      // A resize belongs to the divider even when dragged far to the right.
      if (cdp) {
        const box = await list.locator('.sidebar-divider').boundingBox();
        const divider = box.x + box.width / 2;
        await drag(90, divider);
        await send('pointerup', divider + 90);
        assert.ok(await preview.isHidden());
        assert.ok((await list.boundingBox()).width > divider + 25);
      }
      await page.getByRole('button', { name: 'Hide thread list' }).tap();
      await list.waitFor({ state: 'detached' });
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(150);
    }
    // Short reports are ordinary selectable text. Links, Reply and
    // Back each retain their own surface, in either conversation layout.
    const report = page.locator('#message-m35');
    const joined = page.locator('.messages > [data-continued] .relay-report');
    assert.deepEqual(await joined.evaluateAll(rows => rows.map(el => el.id)),
      name === 'transcript' ? [] : ['message-m35', 'message-m39']);
    if (name !== 'transcript') {
      const first = await page.locator('#message-m34').boundingBox();
      assert.ok(Math.abs(first.y + first.height - (await report.boundingBox()).y) < 1);
      assert.ok((await report.locator('.report-title').boundingBox()).width <= 1);
      if (name !== 'desktop') assert.ok((await report.locator('.message-more').boundingBox()).height >= 44);
    }
    const prose = report.locator('.body p');
    await prose.evaluate(el => el.scrollIntoView({ block: 'center' }));
    assert.equal(await report.locator('.report-toggle').count(), 0);
    assert.equal(await prose.getByRole('link').getAttribute('href'), '/settings');
    assert.equal(await prose.locator('strong').textContent(), '820 pixels');
    assert.ok(await prose.evaluate(el => el.clientHeight <= el.parentElement.clientHeight + 1));
    await capture('brief');
    if (name !== 'desktop') {
      await pullAndReturn(prose.getByRole('link'), 54);
      const rect = await prose.boundingBox();
      const start = Math.round(rect.x + 135), at = Math.round(rect.y + 12);
      await drag(-84, start, at, prose);
      await page.locator('.swipe-reply.ready').waitFor();
      assert.ok(await preview.isHidden());
      await send('pointerup', start - 84, at, prose);
      assert.equal(await page.locator('#quoted-text').innerText(), await prose.innerText());
      await page.getByRole('button', { name: 'Remove quote' }).click();
      await field.blur();

      // A folded report has no .body yet. It quotes the same first line
      // as Reply, preserving the tap target for expanding the full text.
      const folded = page.locator('#message-m39');
      const toggle = folded.locator('.report-toggle');
      const line = toggle.locator('.report-line');
      await toggle.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const bounds = await line.boundingBox();
      const from = Math.round(bounds.x + 145), top = Math.round(bounds.y + 9);
      await drag(75, from, top, line);
      await preview.waitFor();
      await send('pointermove', from+3, top, line);
      await send('pointerup', from+3, top, line);
      if (!cdp) await line.dispatchEvent('click', { detail: 1 });
      await preview.waitFor({state:'hidden'});
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'reversing a pull right does not expand a report');
      await drag(-92, from, top, line);
      const cue = page.locator('.swipe-reply.ready');
      await cue.waitFor();
      await cue.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      assert.ok(await preview.isHidden());
      const moved = await line.boundingBox();
      const icon = await cue.boundingBox();
      assert.ok(moved.x + moved.width <= icon.x && icon.x + icon.width <= width && moved.x >= 0, 'cue clears the report and text stays visible');
      assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 1));
      assert.equal(await folded.locator('.message-actions').evaluate(el => getComputedStyle(el).opacity), '0');
      await capture('folded-reply');
      await send('pointerup', from-92, top, line);
      assert.equal(await page.locator('#quoted-text').innerText(), 'Dark mode is ready.');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await toggle.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      await capture('folded-quote');
      await page.getByRole('button', { name: 'Remove quote' }).click();
      await field.blur();
      await toggle.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      await toggle.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const again = Math.round((await line.boundingBox()).y + 9);
      await drag(-88, from, again, line);
      await cue.waitFor();
      await send('pointermove', from-3, again, line);
      await send('pointerup', from-3, again, line);
      if (!cdp) await line.dispatchEvent('click', { detail: 1 });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'reversing does not expand');
      assert.equal(await page.locator('#quoted-text').count(), 0);
      await line.tap();
      await folded.locator('.report-body').waitFor();
      await toggle.press('Enter');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      if (cdp) {
        await toggle.evaluate(el => el.scrollIntoView({ block: 'center' }));
        const startY = Math.round((await line.boundingBox()).y + 8);
        const before = await page.evaluate(() => scrollY);
        await send('pointerdown', from, startY);
        for (const dy of [12, 25, 44, 60]) await send('pointermove', from+2, startY+dy);
        await page.waitForTimeout(120);
        await send('pointerup', from+2, startY+60);
        await page.waitForFunction(y => scrollY < y - 10, before);
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('#quoted-text').count(), 0);
      }
    }
    await row.evaluate(el => el.scrollIntoView({block:'center'}));
    await page.locator('[data-reading-thread]').waitFor();
    const reading = await page.evaluate(() => scrollY);
    if (name !== 'desktop') {
      // A deliberate short drag springs back, without losing reading position.
      await drag(68);
      // WebKit and Firefox can dispatch the preceding scrollIntoView's
      // event after touch-down. The document has not actually moved.
      await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
      await preview.waitFor();
      await page.waitForTimeout(140);
      await send('pointerup', x+68);
      await preview.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(() => scrollY), reading);
      await pointer('pointerdown', x);
      await pointer('pointermove', x+40);
      await preview.waitFor();
      await page.evaluate(() => scrollBy(0, -20));
      await preview.waitFor({state:'hidden'});
      await pointer('pointerup', x+dist);
      assert.equal(page.url(), base+'/t/16');
      await page.evaluate(y => scrollTo(0, y), reading);
      for (const action of ['edge', 'vertical', 'selection', 'pinch', 'cancel']) {
        if (action === 'selection') await row.evaluate(el => window.getSelection().selectAllChildren(el));
        await pointer('pointerdown', action === 'edge' ? width-6 : x);
        await pointer('pointermove', x+40, action === 'vertical' ? y+110 : y);
        await pointer('pointermove', x+dist);
        if (action === 'pinch') await pointer('pointerdown', x, y, {pointerId:2,isPrimary:false});
        await pointer(action === 'cancel' ? 'pointercancel' : 'pointerup', x+dist);
        if (action === 'pinch') await pointer('pointerup', x, y, {pointerId:2,isPrimary:false});
        if (action === 'selection') await row.evaluate(() => window.getSelection().removeAllRanges());
        assert.ok(await preview.isHidden(), action);
        assert.equal(page.url(), base+'/t/16');
      }
    }
    await drag(dist);
    if (name === 'desktop') {
      await send('pointerup', x+dist);
      assert.ok(await preview.isHidden());
      await capture('thread');
      await page.close();
      continue;
    }
    await preview.waitFor();
    assert.equal(await preview.locator('.inbox').count(), 1);
    assert.ok(Math.abs((await preview.locator('a[href="/t/16"]').boundingBox()).y - top) < 2);
    await page.waitForFunction(dx => Math.abs(document.querySelector('.thread-layout').getBoundingClientRect().x - dx) < 2, dist);
    assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
    await capture('peek');
    await send('pointermove', x+25);
    await send('pointerup', x+25);
    await preview.waitFor({state:'hidden'});
    assert.equal(page.url(), base + '/t/16');
    await page.evaluate(() => {
      if (!document.startViewTransition) return;
      const original = document.startViewTransition.bind(document);
      document.startViewTransition = fn => { window.extraTransition = true; return original(fn); };
    });
    // The same message supports two independent directions. A reversal
    // never switches gestures halfway through or leaves a quote.
    await pullAndReturn(page.locator('#message-m32 .body'));
    const text = await row.boundingBox();
    const textX = Math.ceil(text.x + 140);
    const textY = Math.round(text.y + text.height / 2);
    await drag(Math.round(width * .43), textX, textY, row);
    await preview.waitFor();
    assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
    await capture('message-right');
    await send('pointermove', textX + 14, textY, row);
    await send('pointerup', textX + 14, textY, row);
    await preview.waitFor({state:'hidden'});
    assert.equal(await page.locator('#quoted-text').count(), 0);
    await drag(-98, textX, textY, row);
    await page.locator('.swipe-reply.ready').waitFor();
    const footer = page.locator('#message-m33 .message-footer');
    assert.equal(await footer.evaluate(el => getComputedStyle(el).opacity), '0');
    await capture('reply');
    assert.ok(await preview.isHidden());
    await send('pointermove', textX - 16, textY, row);
    await send('pointerup', textX - 16, textY, row);
    assert.equal(await page.locator('#quoted-text').count(), 0);
    await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await footer.elementHandle());

    // Start in the middle of the page, in the space between messages.
    const mid = Math.round(width * .34);
    const gap = await surface.evaluate((el, x) => {
      for (let y = Math.floor(innerHeight * .4); y < innerHeight - 80; y++) {
        if (document.elementFromPoint(x, y) === el) return y;
      }
    }, mid);
    assert.ok(gap, 'thread has a visible gap between messages');
    await drag(dist, mid, gap);
    await preview.waitFor();
    assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
    await capture('background');
    await send('pointermove', mid + 16, gap);
    await send('pointerup', mid + 16, gap);
    await preview.waitFor({state:'hidden'});

    // The same pull works inside the composer, even with a draft.
    const fieldY = Math.round((await field.boundingBox()).y + 20);
    await drag(dist, mid, fieldY, field);
    await preview.waitFor();
    await capture('composer');
    await send('pointermove', mid + 16, fieldY, field);
    await send('pointerup', mid + 16, fieldY, field);
    await preview.waitFor({state:'hidden'});
    assert.ok(await field.evaluate(el => el !== document.activeElement));
    await field.focus();
    for (const state of ['focused', 'draft']) {
      if (state === 'draft') {
        await field.fill('Keep my draft');
        await field.blur();
      }
      await drag(100, mid, fieldY, field);
      await preview.waitFor();
      await send('pointermove', mid + 10, fieldY, field);
      await send('pointerup', mid + 10, fieldY, field);
      await preview.waitFor({state:'hidden'});
      assert.equal(await field.inputValue(), state === 'draft' ? 'Keep my draft' : '');
    }
    // The padding around a field is still available with a draft.
    const padding = Math.round((await page.locator('.composer-wrap').boundingBox()).y + 4);
    const wrap = page.locator('.composer-wrap');
    const late = Math.round(width * .65);
    const travel = Math.round(width * .27);
    await drag(travel, late, padding, wrap);
    await preview.waitFor();
    await page.waitForTimeout(120);
    await send('pointerup', late + travel, padding, wrap);
    await page.waitForURL(base+'/');
    await link.waitFor();
    assert.ok(Math.abs((await link.boundingBox()).y - top) < 2);
    await capture('returned');
    assert.ok(!await page.evaluate(() => window.extraTransition), 'no additional crossfade after the swipe');
    await page.goForward();
    await row.waitFor();
    await page.waitForTimeout(380);
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - reading) < 2, 'Forward restores the reading position');
    assert.equal(await field.inputValue(), 'Keep my draft');
    await field.fill('');
    await field.blur();
    // A notification opens a thread without a cached list or a prior
    // history entry. Swipe still works and must not leave the site.
    await page.emulateMedia({reducedMotion:'reduce'});
    questions = [{id:'demo',thread_id:id,prompt:'Try the tablet layout?',options:[{label:'Yes'}, {label:'Later'}],
      allow_freeform:true,multi_select:false,status:'pending',answer:null,meta:{},created_at:ago(5),answered_at:null,expires_at:ago(-60)}];
    await page.goto(base + '/t/16');
    await row.waitFor();
    await row.evaluate(el => el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(160);
    const count = requests.length;
    const headerHeight = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--topbar-h'));
    const initial = await headerHeight();
    const direct = await row.boundingBox();
    const origin = Math.round(direct.x + 48);
    const center = Math.round(direct.y + direct.height / 2);
    await drag(dist, origin, center, row);
    const first = preview.locator('.thread-row').first();
    await first.waitFor();
    assert.ok(await preview.evaluate(el => el.inert));
    const pos = (await first.boundingBox()).y;
    assert.ok(await preview.locator('.thread-row').count() < threads.length);
    assert.equal(await page.locator('#q-prompt-demo').count(), 1, 'question prompt IDs stay unique during a peek');
    assert.ok(await preview.getByText('Try the tablet layout?').count());
    await capture('direct');
    assert.equal(await headerHeight(), initial);
    assert.deepEqual(requests.slice(count), [], 'peeking is local and does not refresh or mark threads read');
    await send('pointerup', origin+dist, center, row);
    await page.waitForURL(base+'/');
    await link.waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.ok(Math.abs((await page.locator('#root .inbox .thread-row').first().boundingBox()).y - pos) < 2);
    questions = [];
    if (name === 'phone') {
      await page.goto(base + '/saved');
      await page.locator('.saved-entry').click();
      await row.waitFor();
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(240);
      await drag(dist);
      await preview.locator('.inbox').waitFor();
      await send('pointerup', x+dist);
      await page.waitForURL(base+'/');
      await link.waitFor();

      await page.goto(base + '/');
      const search = page.getByPlaceholder('Search threads');
      await search.fill('Design review');
      await page.waitForTimeout(400);
      await link.click();
      await row.waitFor();
      await row.evaluate(el => el.scrollIntoView({block:'center'}));
      await page.waitForTimeout(240);
      await drag(dist);
      await preview.locator('.inbox').waitFor();
      await send('pointerup', x+dist);
      await page.waitForURL(base+'/');
      assert.equal(await search.inputValue(), 'Design review');
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS swipe back to list, reversal and history');
} finally {
  await browser.close();
  await server.close();
}
