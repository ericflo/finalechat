#!/usr/bin/env node
// Per-thread inbox actions, selection gestures and failure recovery against mocked APIs.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inbox-actions';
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
  for (const [name, width, height] of [['narrow', 320, 640], ['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', hasTouch: width < 960,
      colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { if (window.denyCopy) throw Error("Clipboard unavailable"); window.copied = s; } } });
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    // Exercise the shortest touch and mouse targets as well as the
    // detailed rows. Revealing actions must not shift the next thread.
    if (name === 'narrow' || name === 'desktop') {
      await page.addInitScript(() => localStorage.setItem('fc.inboxDensity', 'Compact'));
    }
    const subject = thread('first', 'Release checklist', {
      external_id: 'eagent:1794096000123',
      unread_count: 5, description: 'The tablet and phone checks are complete. Desktop testing is next.',
      preview: 'All 71 tests passed.', last_activity_at: ago(3),
    });
    const threads = [subject,
      thread('two', 'Design review', { preview: 'I moved the search field above the list.', last_activity_at: ago(10) }),
      thread('three', 'Welcome page', { preview: 'How does it look on a phone?', preview_sender: 'user', last_activity_at: ago(15) }),
      thread('four', 'Weekly report', { muted: true, preview: 'The report is ready to share.', last_activity_at: ago(90) }),
    ];
    let fail = false;
    const writes = [];
    const previews = [];
    const gallery = process.env.FINALECHAT_GALLERY_FIXTURES;
    const imageRequests = [];
    const images = ['Before', 'Phone', 'Tablet', 'Desktop', 'After'].map((label, i) => ({
      id: 'shot' + i, message_id: i < 3 ? 'first0' : 'first2', thread_id: 'first', created_at: ago(7),
      filename: label + '.png', kind: 'image', size: 138200, content_type: 'image/png',
      width: [390, 390, 820, 1366, 390][i], height: [844, 844, 1180, 900, 844][i],
      url: '/og.jpg?original=' + i, thumb_url: '/og.jpg?thumb=' + i, display_url: '/og.jpg?display=' + i,
    }));
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (url.pathname === '/og.jpg' && url.search) {
        const [kind, i] = [...url.searchParams][0];
        imageRequests.push([kind, i]);
        if (gallery) return route.fulfill({ path: path.join(gallery, i + '.png'), contentType: 'image/png' });
      }
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      const counts = { pending_questions: 0, unread_threads: subject.unread_count ? 1 : 0 };
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts, features: [] });
      if (p === '/counts') return json({ counts });
      if (p === '/threads') return json({ threads });
      if (p === '/threads/two') return json({ thread: threads[1] });
      if (p === '/threads/two/read') return json({ thread: threads[1] });
      if (p === '/messages/row45') return json({ message: {
        thread_id: 'two', id: 'row45', created_at: ago(15), meta: {}, format: 'text',
        sender: 'agent', origin: 'token', body: threads[1].preview,
      } });
      if (p === '/messages/first4/saved' && req.method() === 'PUT') {
        return json({ message_id: 'first4', thread_id: 'first', saved: req.postDataJSON().saved });
      }
      assert.ok(!p.startsWith('/messages/'), 'the preview reader already has these messages');
      const recent = threads.find(t => p === '/threads/' + t.id + '/messages');
      if (recent) {
        assert.equal(req.method(), 'GET');
        if (recent.id === 'two' && url.searchParams.get('limit') !== '5') {
          const text = ['I moved the search field above the list on wide screens.', 'Does that leave enough room to preview a thread?', 'Yes, even at the narrowest width you can see all the actions.'];
          return json({ messages: Array.from({ length: 48 }, (_, i) => ({
            body: text[i % 3], thread_id: 'two', id: 'row' + i, created_at: ago(60 - i), meta: {}, format: 'text',
            sender: i % 3 === 1 ? 'user' : 'agent', origin: i % 3 === 1 ? 'session' : 'token',
          })), has_more: false });
        }
        assert.equal(url.searchParams.get('limit'), '5');
        previews.push(recent.id);
        const bodies = recent === subject ? [
          'The tablet and phone checks passed.',
          'What about the desktop layout?',
          'I moved the search box above the list on wide screens.',
          'Can you run the full suite?',
          subject.preview,
        ] : [recent.preview];
        return json({ messages: bodies.map((body, i) => ({
          body, thread_id: recent.id, id: recent.id === 'two' ? 'row45' : recent.id + i, created_at: ago(7 - i), meta: {}, format: 'text',
          attachments: images.filter(image => image.message_id === recent.id + i),
          sender: i % 2 ? 'user' : 'agent', origin: i % 2 ? 'session' : 'token',
        })), has_more: true });
      }
      if (p === '/threads/first/unread') {
        assert.equal(req.method(), 'POST');
        assert.deepEqual(req.postDataJSON(), {});
        if (fail) return json({ error: { code: 'busy', message: 'Try again in a moment.' } }, 503);
        subject.unread_count = 1;
        return json({ thread: subject });
      }
      if (p === '/threads/bulk') {
        assert.deepEqual(req.postDataJSON(), { ids: ['first'], mark_read: true });
        subject.unread_count = 0;
        return json({ threads: [subject], deleted: [] });
      }
      if (p === '/threads/first' && req.method() === 'PATCH') {
        if (fail) return json({ error: { code: 'busy', message: 'Try again in a moment.' } }, 503);
        const patch = req.postDataJSON();
        writes.push(patch);
        if ('archived' in patch) subject.archived_at = patch.archived ? ago(0) : null;
        Object.assign(subject, patch, { updated_at: ago(0) });
        return json({ thread: subject });
      }
      assert.equal(req.method(), 'GET');
      assert.ok(!p.startsWith('/threads/first'), 'inbox actions must not open the conversation');
      return json({ questions: [], sessions: [], resources: [], connectors: [], subscriptions: [] });
    });
    await page.goto(base + '/');
    const button = name => page.getByRole('button', { name, exact: true });
    const menu = button('Actions for Release checklist');
    const sheet = page.getByRole('dialog', { name: 'Thread actions' });
    const action = name => sheet.getByRole('button', { name, exact: true });
    await menu.waitFor();
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await capture('inbox');
    const entry = page.locator('.thread-entry').filter({hasText:'Release checklist'});
    const link = entry.locator('.thread-row');
    const quick = entry.getByRole('group', { name: 'Quick actions for Release checklist' });
    const revealed = async () => page.waitForFunction(el => el.scrollLeft > 0 &&
      Math.abs(el.scrollLeft + el.clientWidth - el.scrollWidth) < 2, await entry.elementHandle());
    const frame = await entry.boundingBox();
    const peek = page.getByRole('status', { name: 'Thread preview' });
    const held = engine === 'chromium' && width < 960 && await page.context().newCDPSession(page);
    const target = await menu.boundingBox();
    assert.deepEqual(imageRequests, [], 'a plain inbox never downloads images from threads');
    const point = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
    if (held) await held.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
    }
    await peek.locator('.preview-tail').getByText(subject.preview).waitFor();
    assert.equal(await peek.locator('.preview-tail > div').count(), 5);
    const checkImages = async panel => {
      await panel.getByText('5 images').waitFor();
      const strip = panel.locator('.preview-images');
      assert.equal(await strip.locator('img').count(), 4);
      // A lazy image can still be selecting its source when the strip
      // appears. Check the displayed images after loading has settled.
      await page.waitForFunction(el => {
        const images = [...el.querySelectorAll('img')];
        return images.length === 4 && images.every(img => img.complete && img.naturalWidth && img.clientHeight);
      }, await strip.elementHandle());
      assert.ok(await strip.evaluate(el => el.scrollWidth <= el.clientWidth));
    };
    await checkImages(peek);
    assert.equal(await peek.getByRole('button').count(), 0);
    assert.deepEqual(imageRequests.map(([kind, i]) => kind+i).sort(), ['thumb1', 'thumb2', 'thumb3', 'thumb4']);
    await capture('preview');
    const bounds = await peek.boundingBox();
    assert.ok(bounds.y > frame.y + frame.height && bounds.y + bounds.height < height);
    const slidePreview = async dx => {
      const position = { x: point.x + dx, y: point.y };
      if (held) await held.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [position] });
      else await page.mouse.move(position.x, position.y);
    };
    const overlay = page.locator('.file-peek');
    const showing = file => overlay.locator('.peek-caption').getByText(file).waitFor();
    await slidePreview(-54);
    await showing('After.png');
    await slidePreview(-108);
    await showing('Desktop.png');
    await page.waitForFunction(() => {
      const el = document.querySelector('.peek-image');
      return el?.src.endsWith('display=3') && el.complete && el.naturalWidth;
    });
    await capture('slide');
    await slidePreview(0);
    await overlay.waitFor({ state: 'detached' });
    assert.ok(await peek.isVisible());
    await slidePreview(-54);
    await showing('After.png');
    if (held) {
      await held.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await held.detach();
    } else await page.mouse.up();
    await peek.waitFor({state:'detached'});
    assert.equal(await overlay.count(), 0);
    assert.equal(await entry.evaluate(el => el.scrollLeft), 0);
    assert.equal(await sheet.count(), 0);
    assert.equal(subject.unread_count, 5);
    assert.deepEqual(previews, ['first']);
    await link.focus();
    await page.keyboard.down('Space');
    await peek.locator('.preview-tail > div').last().waitFor();
    await page.keyboard.press('ArrowLeft');
    await showing('After.png');
    await page.keyboard.press('ArrowLeft');
    await showing('Desktop.png');
    await page.keyboard.press('ArrowRight');
    await showing('After.png');
    await page.keyboard.press('ArrowDown');
    await peek.locator('.preview-tail').getByText(threads[1].preview).waitFor();
    assert.equal(await overlay.count(), 0);
    assert.equal(await peek.locator('img').count(), 0, 'moving to a text-only thread clears the strip');
    await page.keyboard.up('Space');
    await peek.waitFor({state:'detached'});
    assert.deepEqual(previews, ['first', 'first', 'two']);
    if (engine === 'chromium' && width < 960) {
      const session = await page.context().newCDPSession(page);
      const slide = async (dx, origin = { x: frame.x + frame.width - 64, y: frame.y + 24 }) => {
        const point = (offset) => ({ x: origin.x + offset, y: origin.y });
        const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
        await touch('touchStart', [point(0)]);
        for (let i = 1; i <= 10; i++) await touch('touchMove', [point(dx * i / 10)]);
        await page.waitForTimeout(120);
        await touch('touchEnd', []);
        await page.waitForTimeout(380);
      };
      await slide(-58);
      assert.equal(await entry.evaluate(el => el.scrollLeft), 0, 'a short drag cancels');
      // A quick swipe from the same dots still exposes the row actions.
      await slide(-170, name === 'phone' ? point : undefined);
      await revealed();
      await capture('swipe');
      assert.equal(await quick.getByRole('button').count(), 3);
      assert.equal(subject.unread_count, 5);
      await page.touchscreen.tap(frame.x + 40, frame.y + 22);
      await quick.waitFor({state:'hidden'});
      await session.detach();
    }
    await link.press('ArrowRight');
    await revealed();
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-label')==='Mark as read');
    assert.equal((await entry.boundingBox()).height,frame.height);
    await capture('keys');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Star thread');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Mark as read');
    await page.keyboard.press('Escape');
    await quick.waitFor({state:'hidden'});
    assert.ok(await link.evaluate(el=>document.activeElement===el));
    assert.deepEqual(writes, []);

    if (width < 960) await menu.tap();
    else await menu.press('Enter');
    await action('Mark as read').waitFor();
    assert.equal(subject.unread_count, 5);
    assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth));
    await capture('actions');
    assert.equal(previews.length, 3, 'opening actions alone never requests messages');
    assert.ok(!imageRequests.some(([kind]) => kind === 'original'));
    imageRequests.length = 0;
    await action('Preview').click();
    const inline = sheet.getByRole('region', { name: 'Thread preview' });
    await inline.locator('.preview-tail').getByText(subject.preview).waitFor();
    assert.equal(await inline.getByRole('link', { name: 'Open thread' }).getAttribute('href'), '/t/first');
    assert.equal(subject.unread_count, 5);
    await checkImages(inline);
    await capture('inline');
    assert.ok(imageRequests.every(([kind]) => kind === 'thumb'));
    const reader = page.getByRole('dialog', { name: 'Read preview' });
    const readLast = inline.getByRole('button', { name: subject.preview });
    if (width < 960) await readLast.tap();
    else await readLast.press('Enter');
    await reader.getByText('5 / 5').waitFor();
    const saveReply = reader.getByRole('button', { name: 'Save message' });
    const unsave = reader.getByRole('button', { name: 'Remove from saved messages' });
    await saveReply.press('Enter');
    await unsave.waitFor();
    assert.equal(await page.locator('.toast').count(), 0);
    await capture('bookmarked');
    await page.keyboard.press('ArrowLeft');
    await reader.getByText('4 / 5').waitFor();
    await page.keyboard.press('ArrowRight');
    await unsave.waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await readLast.click();
    await unsave.click();
    await saveReply.waitFor();
    await reader.getByRole('button', { name: 'Previous result' }).click();
    await reader.getByText('Can you run the full suite?').waitFor();
    await reader.getByRole('button', { name: 'Previous result' }).click();
    await reader.getByText('3 / 5').waitFor();
    assert.equal(await reader.getByRole('link', { name: 'Show in thread' }).getAttribute('href'), '/t/first?m=first2');
    await reader.locator('.original-content img').first().waitFor();
    await capture('read-preview');
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await inline.waitFor();
    assert.equal(await page.evaluate(() => document.body.style.position), 'fixed');
    assert.equal(previews.length, 4);
    assert.equal(subject.unread_count, 5);
    const viewer = page.getByRole('dialog', { name: 'Image viewer' });
    const image = inline.getByRole('button', { name: 'Open Phone.png' });
    await image.press('Enter');
    await viewer.locator('.viewer-title').getByText('Phone.png').waitFor();
    await page.keyboard.press('ArrowLeft');
    await viewer.locator('.viewer-title').getByText('Before.png').waitFor();
    assert.ok(!imageRequests.some(([kind]) => kind === 'original'));
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await image.evaluate(el => document.activeElement === el));
    await inline.getByRole('button', { name: 'View all 5 images' }).click();
    await viewer.locator('.viewer-title').getByText('Before.png').waitFor();
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'first0' }),
    })), subject);
    await viewer.waitFor({ state: 'detached' });
    await inline.getByText('2 images').waitFor();
    assert.equal(await image.count(), 0, 'deleting a message closes the gallery and removes its thumbnails');
    assert.equal(subject.unread_count, 5);
    assert.equal(new URL(page.url()).pathname, '/');
    await action('Hide').click();
    await inline.waitFor({ state: 'detached' });
    assert.equal((await entry.boundingBox()).height, frame.height);
    const handle = sheet.locator('.grabber');
    const handleRect = await handle.boundingBox();
    const top = (await sheet.boundingBox()).y;
    const dragX = handleRect.x + handleRect.width / 2 + 28; // Within the padded target.
    const dragY = handleRect.y + handleRect.height / 2 - 4;
    const touch = engine === 'chromium' && width < 960 && await page.context().newCDPSession(page);
    const down = () => touch ? touch.send('Input.dispatchTouchEvent', {
      type:'touchStart',touchPoints:[{x:dragX, y:dragY}],
    }) : page.mouse.move(dragX, dragY).then(() => page.mouse.down());
    const move = dy => touch ? touch.send('Input.dispatchTouchEvent', {
      type:'touchMove',touchPoints:[{x:dragX,y:dragY+dy}],
    }) : page.mouse.move(dragX, dragY+dy);
    const up = () => touch ? touch.send('Input.dispatchTouchEvent', {
      type:'touchEnd',touchPoints:[],
    }) : page.mouse.up();
    await down();
    for (let i=1; i<=8; i++) await move(i*15);
    await page.waitForFunction(y => Math.abs(document.querySelector('.sheet').getBoundingClientRect().y-y) < 2, top+120);
    const pull = path.join(shots, name+'-pull.png');
    await page.screenshot({path:pull});
    console.log(pull);
    for (let i=1; i<=6; i++) await move(120-i*15);
    await up();
    await page.waitForFunction(() => !document.querySelector('.grabber.pulling'));
    assert.ok(Math.abs((await sheet.boundingBox()).y - top) < 2);
    await page.emulateMedia({reducedMotion:name === 'tablet' ? 'reduce' : 'no-preference'});
    await down();
    for (let i=1; i<=10; i++) await move(i*16);
    await up();
    await sheet.waitFor({state:'detached'});
    if (touch) await touch.detach();
    await page.emulateMedia({reducedMotion:null});
    assert.deepEqual(writes, [], 'dragging the sheet never clicks an action');
    assert.equal(subject.unread_count, 5);
    await menu.click();
    await sheet.waitFor();
    const copySession = action('Copy eagent session ID');
    assert.match(await copySession.innerText(), /1794096000123/);
    await copySession.click();
    assert.equal(await page.evaluate(() => window.copied), '1794096000123');
    assert.equal(subject.unread_count, 5);
    assert.deepEqual(writes, [], 'copying a session ID does not open or mark the thread read');
    await action('Copy thread link').click();
    await action('Copied').waitFor();
    assert.equal(await page.evaluate(() => window.copied), base + '/t/first');
    await page.evaluate(() => { window.denyCopy = true; });
    await copySession.click();
    const manual = sheet.getByRole('textbox');
    await page.waitForFunction(() => document.activeElement?.selectionEnd === 13);
    assert.equal(await manual.inputValue(), '1794096000123');
    await capture('manual');
    await page.evaluate(() => { window.denyCopy = false; });
    await copySession.click();
    await manual.waitFor({ state: 'detached' });
    await action('Mark as read').click();
    await sheet.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.unread-count').count(), 0);
    await menu.click();
    await action('Mark as unread').waitFor();
    assert.equal(await page.locator('.toast').count(), 0, 'the previous notice covered the actions sheet');
    assert.ok(await action('Delete thread').evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }));
    await capture('mark-unread');
    fail = true;
    await action('Mark as unread').click();
    await sheet.getByRole('alert').waitFor();
    assert.equal(await page.locator('.unread-count').count(), 0);
    fail = false;
    await action('Mark as unread').click();
    await sheet.waitFor({ state: 'hidden' });
    await page.getByText('Marked as unread', { exact: true }).waitFor();
    assert.equal(await page.locator('.toast').count(), 1, 'the old read confirmation returned');
    assert.equal(await page.locator('.unread-count').textContent(), '1');
    const notice = page.locator('.toast');
    // Measure after the fractional translate of the entrance has settled.
    await notice.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    assert.ok((await notice.boundingBox()).height <= 36);
    assert.ok((await notice.locator('.toast-close').boundingBox()).height >= 44);
    await capture('unread');
    if (width < 960) {
      const cdp = engine === 'chromium' && await page.context().newCDPSession(page);
      const box = await notice.locator('.toast-text').boundingBox();
      const y = box.y + box.height / 2;
      const send = async (kind, dx) => {
        const x = box.x + box.width / 2 + dx;
        if (cdp) await cdp.send('Input.dispatchTouchEvent', {
          type: {pointerdown:'touchStart', pointermove:'touchMove', pointerup:'touchEnd'}[kind],
          touchPoints: kind === 'pointerup' ? [] : [{x, y}],
        });
        else await notice.locator('.toast-text').dispatchEvent(kind, {
          pointerType:'touch', pointerId:3, isPrimary:true, clientX:x, clientY:y,
        });
      };
      const direction = name === 'narrow' ? -1 : 1;
      for (const travel of [32, 102]) {
        await send('pointerdown', 0);
        for (let i = 1; i <= 6; i++) await send('pointermove', direction * travel * i / 6);
        await page.waitForFunction(dx => Math.abs(parseFloat(document.querySelector('.toast').style.translate) - dx) < 2,
          direction * travel);
        await send('pointerup', direction * travel);
        if (travel === 32) await page.waitForFunction(() => !document.querySelector('.toast').style.translate);
        else await notice.waitFor({state:'detached'});
      }
      if (cdp) await cdp.detach();
      assert.equal(subject.unread_count, 1, 'dismissing feedback did not activate a row');
    }
    await menu.click();
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await link.press('ArrowRight');
    await quick.getByRole('button', { name: 'Mark as read' }).press('Enter');
    await quick.waitFor({ state: 'hidden' });
    assert.ok(await link.evaluate(el => document.activeElement === el));
    await menu.click();
    fail = true;
    await action('Mute notifications').click();
    await sheet.getByRole('alert').waitFor();
    assert.equal(subject.muted, false);
    fail = false;
    await action('Mute notifications').click();
    await sheet.waitFor({ state: 'hidden' });
    if (name === 'narrow') {
      await page.locator('.toast').filter({ hasText: 'Thread muted' }).waitFor();
      await menu.click();
      await action('Unmute').waitFor();
      assert.equal(await page.locator('.toast').count(), 0);
      await capture('paused');
      // Hold the menu open past Undo's normal eight-second lifetime.
      await page.waitForTimeout(8200);
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      await page.locator('.toast').filter({ hasText: 'Thread muted' }).waitFor();
      await capture('resumed');
    }
    const muted = page.locator('.toast').filter({ hasText: 'Thread muted' });
    const undo = muted.getByText('Undo');
    await undo.waitFor();
    assert.ok((await muted.boundingBox()).height <= 48);
    await page.mouse.move(0, 0);
    const timer = muted.locator('.toast-countdown');
    await timer.waitFor({state:'attached'});
    await undo.focus();
    await timer.waitFor({state:'detached'});
    await undo.blur();
    await timer.waitFor({state:'attached'});
    assert.equal(await timer.evaluate(el => el.getAnimations()[0]?.effect.getTiming().duration), 8000);
    const timed = path.join(shots, name+'-undo.png');
    await page.waitForTimeout(280);
    await page.screenshot({path:timed});
    console.log(timed);
    await undo.click();
    await page.locator('.thread-row').filter({ hasText: 'Release checklist' }).locator('.muted-icon').waitFor({ state: 'hidden' });
    await link.press('ArrowRight');
    await quick.getByRole('button', { name: 'Archive' }).press('Enter');
    await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('href') === '/t/two');
    await page.locator('.toast').filter({ hasText: 'Thread archived' }).getByText('Undo').click();
    await menu.click();
    await action('Delete thread').click();
    if (name === 'phone') {
      const confirm = page.getByRole('dialog').filter({has:button('Cancel')});
      const grip = confirm.locator('.grabber');
      await grip.waitFor();
      await page.waitForTimeout(340);
      const {x, y} = await grip.boundingBox();
      // A cancelled pointer does not dismiss the confirmation. A
      // deliberate pull dismisses it without confirming the deletion.
      await grip.dispatchEvent('pointerdown', {pointerId:2,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:y});
      await grip.dispatchEvent('pointermove', {pointerId:2,pointerType:'touch',isPrimary:true,clientX:x,clientY:y+94});
      await grip.dispatchEvent('pointercancel', {pointerId:2,pointerType:'touch',isPrimary:true});
      assert.ok(await confirm.isVisible());
      assert.equal(await confirm.evaluate(el => el.style.translate), '');
      await page.mouse.move(x+18,y+2);
      await page.mouse.down();
      await page.mouse.move(x+18,y+110,{steps:7});
      await page.mouse.up();
      await confirm.waitFor({state:'detached'});
    } else await button('Cancel').click();
    await menu.click();
    await action('Edit title and summary').click();
    await page.locator('#rename').fill('Release checks');
    await button('Save').click();
    await button('Actions for Release checks').waitFor();
    assert.deepEqual(writes, [{ muted: true }, { muted: false }, { archived: true }, { archived: false }, { title: 'Release checks' }]);

    const row = page.locator('.thread-row').filter({ hasText: 'Design review' });
    const box = await row.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 24);
    await page.mouse.down();
    await button('Done selecting').waitFor();
    await row.dispatchEvent('contextmenu');
    await page.mouse.up();
    assert.equal(await row.getByRole('checkbox').isChecked(), true);
    const first = page.locator('.thread-row').first();
    await first.click();
    await page.locator('.thread-row').last().click({ modifiers: ['Shift'] });
    assert.equal(await page.locator('.thread-row.selected').count(), 4);
    await first.getByRole('checkbox').click();
    await page.locator('.thread-row').last().getByRole('checkbox').click({ modifiers: ['Shift'] });
    assert.equal(await page.locator('.thread-row.selected').count(), 0);
    await button('Done selecting').click();
    assert.equal(new URL(page.url()).pathname, '/');
    if (width >= 760) {
      await page.goto(base + '/t/two');
      await page.locator('#message-row47').waitFor();
      if (name === 'tablet') await button('Show thread list').tap();
      const sidebar = page.locator('.thread-sidebar');
      const target = sidebar.locator('[data-preview-thread="first"]');
      const current = sidebar.locator('[aria-current]');
      const draft = page.locator('.composer textarea');
      await draft.fill('Can we keep the search open?');
      await page.evaluate(() => scrollTo(0, 480));
      const top = await page.evaluate(() => scrollY);
      const first = await current.boundingBox();
      const pin = sidebar.getByRole('region', { name: 'Pinned preview' });
      const more = sidebar.getByRole('button', { name: 'Actions for Release checks' });
      if (name === 'tablet') await more.tap();
      else await target.press('ArrowRight');
      await action('Pin preview in sidebar').waitFor();
      await capture('pin-menu');
      await action('Pin preview in sidebar').click();
      await sheet.waitFor({ state: 'detached' });
      await pin.getByText(subject.preview).waitFor();
      await checkImages(pin);
      await capture('pinned');
      await target.press('Alt+ArrowDown');
      const switcher = page.getByRole('dialog', { name: 'Switch threads' });
      await switcher.waitFor();
      await page.keyboard.press('Escape');
      await switcher.waitFor({ state: 'detached' });
      await pin.getByText(subject.preview).waitFor();
      const sendPin = (type, data) => page.evaluate(([type, data]) => window.stream.dispatchEvent(
        new MessageEvent(type, { data: JSON.stringify(data) })), [type, data]);
      const update = { body: 'The deploy is live. The desktop and tablet checks passed.', id: 'finished',
        thread_id: 'first', created_at: ago(0), sender: 'agent', format: 'text', meta: {} };
      const latest = { ...subject, preview: update.body, last_activity_at: ago(0), updated_at: ago(0), unread_count: 6 };
      // Reading the oldest reply should survive a newer arrival pushing
      // that excerpt out of the live preview.
      const pinnedReader = name === 'desktop' ? page.locator('.pinned-reader .result-reader') : reader;
      await pin.locator('.preview-read').first().press('Enter');
      await pinnedReader.getByText('1 / 5').waitFor();
      const quote = pinnedReader.getByRole('button', { name: 'Quote in draft' });
      assert.equal(await quote.isVisible(), name === 'desktop', 'only beside a visible composer');
      if (name === 'desktop') {
        await pinnedReader.locator('.original-content img').first().waitFor();
        await capture('read-beside');
        assert.equal(await reader.count(), 0);
        const draftBox = await draft.boundingBox();
        assert.ok(draftBox.x + draftBox.width < (await pinnedReader.boundingBox()).x);
        const before = 'I’m comparing the tablet and desktop now.';
        await draft.fill(before);
        await pinnedReader.locator('.md').evaluate(el => {
          const text = el.querySelector('p')?.firstChild ?? el.firstChild;
          window.getSelection().setBaseAndExtent(text, 4, text, 20);
        });
        await quote.click();
        assert.equal(await draft.inputValue(), before + '\n\n> tablet and phone\n\n');
        assert.ok(await draft.evaluate(el => el === document.activeElement && el.selectionEnd === el.value.length));
        await page.keyboard.press('Control+z');
        assert.equal(await draft.inputValue(), before);
        await quote.press('Enter');
        assert.equal(await draft.inputValue(), before + '\n\n> The tablet and phone checks passed.\n\n');
        await capture('quote-beside');
        await button('Undo').click();
        assert.equal(await draft.inputValue(), before);
        await pinnedReader.getByRole('button', { name: 'Next result' }).click();
        const recent = page.locator('.pinned-reader').getByRole('region', { name: 'Recent messages' });
        const selected = recent.locator('.preview-read[aria-pressed=true]');
        await selected.getByText('What about the desktop layout?').waitFor();
        assert.ok((await pin.boundingBox()).height < 50, 'the sidebar pin occupies a single row');
        const bottom = (await recent.boundingBox()).y;
        await recent.getByRole('button', { name: 'Can you run the full suite?' }).click();
        await pinnedReader.getByText('4 / 5').waitFor();
        assert.equal((await recent.boundingBox()).y, bottom, 'preview rows stay still as the report changes');
        await recent.getByRole('button', { name: 'What about the desktop layout?' }).click();
        await pinnedReader.getByText('2 / 5').waitFor();
        await page.keyboard.press('ArrowLeft');
        await pinnedReader.getByText('1 / 5').waitFor();
      }
      await sendPin('message.created', { thread: latest, message: update });
      await pinnedReader.getByText('The tablet and phone checks passed.').waitFor();
      const advance = pinnedReader.getByRole('button', { name: 'Next result' });
      for (let i = 0; i < 4; i++) await advance.click();
      const arrival = pinnedReader.getByRole('button', { name: 'Read first new message' });
      await arrival.waitFor();
      await capture('preview-new');
      await arrival.press('ArrowRight');
      await pinnedReader.getByText(update.body).waitFor();
      assert.equal(await advance.getAttribute('aria-disabled'), 'true');
      await page.keyboard.press('ArrowLeft');
      await pinnedReader.getByText(subject.preview).waitFor();
      await pinnedReader.getByText('4 / 5').waitFor();
      await page.keyboard.press('Escape');
      await pinnedReader.waitFor({ state: 'detached' });
      if (name === 'desktop') {
        await page.waitForFunction(() => document.activeElement?.dataset.previewId === 'first4');
        assert.equal(await draft.inputValue(), 'I’m comparing the tablet and desktop now.');
        await draft.fill('Can we keep the search open?');
      }
      await pin.getByText(update.body).waitFor();
      assert.equal(await pin.locator('.unread-count').textContent(), '6');
      await capture('pinned-live');
      await pin.getByRole('button', { name: 'Open Desktop.png' }).click();
      await viewer.locator('.viewer-title').getByText('Desktop.png').waitFor();
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
      await pin.getByRole('button', { name: update.body }).click();
      await pinnedReader.getByText(update.body).waitFor();
      await sendPin('message.deleted', { thread: { ...subject, updated_at: ago(0) }, message_id: update.id });
      await pinnedReader.waitFor({ state: 'detached' });
      await pin.getByText(update.body).waitFor({ state: 'detached' });
      assert.equal(await draft.inputValue(), 'Can we keep the search open?');
      assert.equal(await page.evaluate(() => scrollY), top);
      await target.press('Shift+Space');
      await pin.waitFor({ state: 'detached' });
      await target.press('Shift+Space');
      // The loading placeholder has the same text. Wait for the actual
      // reply before letting Playwright scroll a moving target into view.
      await pin.getByRole('button', { name: subject.preview }).waitFor();
      await pin.getByRole('button', { name: 'Unpin preview' }).click();
      assert.equal(await page.evaluate(() => scrollY), top);
      await pin.waitFor({ state: 'detached' });
      assert.ok(await target.evaluate(el => el === document.activeElement));
      await target.focus();
      await page.keyboard.down('Space');
      await checkImages(peek);
      await page.keyboard.press('ArrowRight');
      await showing('Before.png');
      await page.keyboard.press('ArrowRight');
      await showing('Phone.png');
      await capture('sidebar-skim');
      await page.keyboard.press('Enter');
      await viewer.locator('.viewer-title').getByText('Phone.png').waitFor();
      await page.keyboard.up('Space');
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
      assert.ok(await target.evaluate(el => document.activeElement === el));
      assert.equal(await draft.inputValue(), 'Can we keep the search open?');
      assert.equal(await page.evaluate(() => scrollY), top);
      if (name === 'desktop') {
        await target.hover();
        await capture('sidebar-hover');
        await page.mouse.down();
        await checkImages(peek);
        await capture('sidebar-preview');
        const rect = await target.boundingBox();
        await page.mouse.move(rect.x + rect.width / 2 + 54, rect.y + rect.height / 2);
        await showing('Before.png');
        await page.mouse.move(rect.x + rect.width / 2 + 108, first.y + first.height / 2);
        await showing('Phone.png');
        await page.mouse.up();
        await peek.waitFor({ state: 'detached' });
        await target.hover(); // The image skim ended over the neighboring thread.
        await button('Actions for Release checks').click();
      } else await target.press('ArrowRight');
      await sheet.waitFor();
      assert.equal(new URL(page.url()).pathname, '/t/two');
      const id = action('Copy eagent session ID');
      await id.click();
      assert.equal(await page.evaluate(() => window.copied), '1794096000123');
      await capture('sidebar-actions');
      await action('Preview').click();
      await sheet.getByText('All 71 tests passed.').waitFor();
      await checkImages(inline);
      await capture('sidebar-expanded');
      await inline.getByRole('button', { name: 'Open Desktop.png' }).click();
      await viewer.locator('.viewer-title').getByText('Desktop.png').waitFor();
      await viewer.getByRole('button', { name: 'Close', exact: true }).click();
      await viewer.waitFor({ state: 'detached' });
      assert.equal(await draft.inputValue(), 'Can we keep the search open?');
      await page.evaluate(() => { window.denyCopy = true; });
      await id.click();
      await sheet.getByRole('textbox').waitFor();
      assert.equal(await sheet.getByRole('textbox').inputValue(), '1794096000123');
      const check = await sheet.boundingBox();
      assert.ok(check.x >= (await sidebar.boundingBox()).width && check.y >= 0 && check.y + check.height <= height);
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      assert.ok(await target.evaluate(el => document.activeElement === el));
      assert.equal(await page.evaluate(() => scrollY), top);
      assert.equal((await current.boundingBox()).y, first.y);
      assert.equal(await draft.inputValue(), 'Can we keep the search open?');
      await current.press('ArrowRight');
      await sheet.waitFor();
      assert.equal(await action('Archive').count(), 0);
      assert.equal(await action('Mark as unread').count(), 0);
      assert.equal(await action('Delete thread').count(), 0);
      await page.keyboard.press('Escape');
      await target.press('ArrowRight');
      await action('Star thread').click();
      await target.locator('.thread-star').waitFor();
      await page.waitForFunction(() => document.activeElement?.dataset.previewThread === 'first');
      await target.press('Shift+Space');
      await pin.waitFor();
      await target.press('ArrowRight');
      await action('Archive').click();
      await pin.waitFor({ state: 'detached' });
      await target.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.activeElement?.classList.contains('sidebar-row'));
      assert.equal(await page.evaluate(() => scrollY), top);
      assert.equal(new URL(page.url()).pathname, '/t/two');
      assert.equal(await draft.inputValue(), 'Can we keep the search open?');
    } else {
      // Both the actions and the reader leave on the same navigation.
      // A stale scroll lock would leave the new conversation immovable.
      await button('Actions for Design review').tap();
      await action('Preview').tap();
      await inline.locator('.preview-read').tap();
      await reader.getByRole('link', { name: 'Show in thread' }).tap();
      await page.locator('#message-row45').waitFor();
      assert.equal(new URL(page.url()).search, '?m=row45');
      await page.waitForFunction(() => !document.body.style.position && !document.body.style.overflow);
      assert.equal(await page.locator('.sheet').count(), 0);
      await capture('open-preview');
      assert.equal(await page.evaluate(() => { scrollTo(0, 100); return scrollY; }), 100);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS inbox actions, retry, undo, selection and editing');
} finally {
  await browser.close();
  await server.close();
}
