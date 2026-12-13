#!/usr/bin/env node
// Check the thread-wide gallery with isolated, paginated files and a mock event stream.
// Uses the same separate Playwright installation as test-inbox-browser.mjs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-thread-files';
const previews = process.env.FINALECHAT_GALLERY_FIXTURES;
const now = new Date().toISOString();
const yesterday = new Date(Date.now() - 86400000).toISOString();
const thread = { id: 'thread', title: 'Design review', agent: 'Codex', meta: {}, unread_count: 0, pending_questions: 0, created_at: now, last_activity_at: now, last_read_at: now };
const account = { id: 'demo', display_name: 'Sam', settings: { remote_mode: false, notify_all_messages: false } };
const files = Array.from({ length: 23 }, (_, n) => {
  const isDoc = n === 2 || n === 7;
  const image = n < 2 ? n : (n - (n > 7 ? 2 : 1)) % 8;
  const filename = ['Design review.png', 'Inbox on mobile.png', 'Feedback.pdf', 'Home page.png',
    'Notifications.png', 'First message.png', 'Account settings.png', 'Release notes.txt'][n] ?? 'Review-round-' + n + '-on-a-narrow-device.png';
  return {
    id: String(n), message_id: 'm' + n, thread_id: thread.id, created_at: n < 6 ? now : yesterday, filename,
    kind: isDoc ? 'file' : 'image', size: 135955 + n * 8209, content_type: isDoc ? 'application/octet-stream' : 'image/png',
    width: 1200, height: 630, url: '/og.jpg?original=' + n,
    ...(isDoc ? {} : { thumb_url: '/og.jpg?preview=' + image, display_url: '/og.jpg?preview=' + image }),
  };
});
const messages = files.map(f => ({
  id: f.message_id, thread_id: thread.id, created_at: f.created_at, body: 'Update for ' + f.filename,
  format: 'text', sender: 'agent', origin: 'token', importance: 'normal', meta: {}, attachments: [f],
}));
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value; } } });
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    let fail = false;
    let delay = false;
    const reads = [];
    let contextReads = 0;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      assert.equal(req.method(), 'GET');
      if (url.pathname === '/og.jpg' && url.searchParams.get('original') === '7') {
        return route.fulfill({ body: 'Release 1.2\n\nBrowser checks passed.\n', contentType: 'application/octet-stream' });
      }
      if (previews && url.pathname === '/og.jpg' && url.searchParams.has('preview')) {
        const preview = Number(url.searchParams.get('preview'));
        return route.fulfill({ path: path.join(previews, preview + '.png'), contentType: 'image/png' });
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      const p = url.pathname.slice('/api/v1'.length);
      if (p === '/auth/status') return json({ authenticated: true, user: account, attachments_enabled: true });
      if (p === '/me') return json({ user: account, counts: {}, attachments_enabled: true });
      if (p === '/threads') return json({ threads: [thread] });
      if (p === '/threads/thread') return json({ thread });
      if (p === '/threads/thread/messages' && url.searchParams.get('limit') === '3') {
        contextReads++;
        if (fail) return json({ error: { message: 'Unavailable' } }, 503);
        const neighbor = (id, sender, body) => ({ ...messages[3], id, sender, body, attachments: [] });
        if (url.searchParams.get('before') === 'm3') return json({ messages: [
          neighbor('earlier', 'agent', 'The setup tabs are ready for review.'),
          neighbor('request', 'user', 'How does the new homepage look on a laptop?'),
        ] });
        assert.equal(url.searchParams.get('after'), 'm3');
        return json({ messages: [
          neighbor('reply', 'user', 'The live demo is easier to spot now.'),
          { id: 'deleted', deleted: true },
          messages[2],
        ] });
      }
      if (p === '/threads/thread/messages') return json({ messages: messages.slice(0, 3).reverse(), has_more: true });
      if (p.startsWith('/messages/') && fail) return json({ error: { message: 'Unavailable' } }, 503);
      if (p.startsWith('/messages/')) return json({ message: messages.find(m => m.id === p.split('/').pop()) });
      if (p === '/threads/thread/attachments') {
        const q = url.searchParams.get('q') || '';
        const kind = url.searchParams.get('kind');
        const start = Number(url.searchParams.get('cursor') || 0);
        reads.push({ q, kind, start });
        if (fail) return json({ error: { message: 'Unavailable' } }, 503);
        if (delay && q === 'home') await new Promise(resolve => setTimeout(resolve, 550));
        const hits = files.filter(f => (!kind || f.kind === kind) && f.filename.toLowerCase().includes(q.toLowerCase()));
        const end = start + 14;
        return json({ attachments: hits.slice(start, end), next_cursor: end < hits.length ? String(end) : undefined });
      }
      return json({ questions: [], sessions: [], connectors: [], resources: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/t/thread');
    await page.locator('#message-m0').waitFor();
    assert.equal(reads.length, 0);
    const panel = page.getByRole('dialog', { name: 'Files and images' });
    const button = name => panel.getByRole('button', { name, exact: true });
    const open = async (viaMenu = false) => {
      if (viaMenu && width < 660) {
        await page.getByRole('button', { name: 'Thread options' }).click();
        await page.getByRole('dialog', { name: 'Thread options' }).getByRole('button', { name: 'Files and images' }).click();
      } else await page.getByRole('button', { name: 'Files and images' }).click();
      await panel.waitFor();
    };
    const galleryButton = page.locator('.topbar').getByRole('button', { name: 'Files and images' });
    await galleryButton.waitFor();
    assert.equal(await galleryButton.count(), 1);
    await capture('toolbar');
    await open();
    const grid = panel.locator('.files-grid article');
    await grid.first().waitFor();
    await grid.first().locator('img').evaluate(el => el.decode());
    assert.ok(await grid.first().locator('.file-name').evaluate(el => {
      const node = el.querySelector('span').firstChild;
      const space = document.createRange();
      space.setStart(node, 6);
      space.setEnd(node, 7);
      return el.textContent === 'Design review.png' && space.getBoundingClientRect().width > 1;
    }), 'grid preserves spaces before the visible filename suffix');
    await capture('gallery');
    const count = async n => {
      await page.waitForFunction(n => document.querySelectorAll('.files-grid article').length === n, n);
    };
    await count(14);
    const visible = () => page.evaluate(() => {
      const scroller = document.querySelector('.files-scroll');
      const view = scroller.getBoundingClientRect();
      return [...scroller.querySelectorAll('article')].filter(tile => {
        const box = tile.getBoundingClientRect();
        return box.top >= view.top && box.bottom <= view.bottom;
      }).length;
    });
    const tilesShown = await visible();
    console.log(name, 'visible tiles', tilesShown);
    assert.ok(tilesShown >= ({phone: 12, tablet: 11, desktop: 12})[name]);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.files-grid article')].every(tile => {
      const target = tile.querySelector('.file-actions button');
      return target.clientWidth >= 44 && target.clientHeight >= 44 && tile.querySelector('time');
    })));
    for (const i of [8, 12]) {
      const variant = grid.nth(i).locator('.file-variant');
      assert.equal(await variant.textContent(), files[i].filename);
      const number = variant.locator('span').nth(1);
      assert.equal(await number.innerText(), String(i));
      assert.ok(await number.evaluate(el => el.scrollWidth <= el.clientWidth), 'visible revision');
    }
    // Press and slide through just the images. Exercise the platform's
    // long-press and click synthesis as well as mouse input.
    const peek = panel.locator('.file-peek');
    const cdp = engine === 'chromium' && name !== 'desktop' ? await page.context().newCDPSession(page) : null;
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    const hold = async (i) => {
      const box = await grid.nth(i).locator('.file-preview').boundingBox();
      const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      if (cdp) await touch('touchStart', point);
      else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      }
      await peek.waitFor();
      return point;
    };
    const release = async () => {
      if (cdp) await touch('touchEnd');
      else await page.mouse.up();
      await peek.waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('dialog', { name: 'Image viewer' }).count(), 0);
      assert.ok(await panel.isVisible());
    };
    const point = await hold(0);
    assert.equal(await peek.locator('bdi').textContent(), files[0].filename);
    const slideTo = async dx => {
      if (cdp) await touch('touchMove', { ...point, x: point.x + dx });
      else await page.mouse.move(point.x + dx, point.y);
    };
    await slideTo(108);
    await peek.getByText('3 / 12').waitFor();
    assert.equal(await peek.locator('bdi').textContent(), files[3].filename, 'skip non-images');
    await slideTo(54);
    await peek.getByText('2 / 12').waitFor();
    await peek.locator('.peek-image').evaluate(img => img.decode());
    await capture('peek');
    await release();
    assert.equal(await panel.locator('.files-scroll').evaluate(el => el.scrollTop), 0);
    await hold(1);
    await release();
    if (name === 'desktop') {
      await hold(0);
      await page.keyboard.press('Escape');
      await peek.waitFor({ state: 'detached' });
      await release();
    }
    if (cdp) {
      const start = { x: point.x, y: point.y + 160 };
      await touch('touchStart', start);
      for (const dy of [15, 40, 80, 125]) await touch('touchMove', { x: start.x, y: start.y - dy });
      await page.waitForFunction(() => document.querySelector('.files-scroll').scrollTop > 0);
      assert.equal(await peek.count(), 0, 'a vertical pan still scrolls the gallery');
      await touch('touchEnd');
      await panel.locator('.files-scroll').evaluate(el => { el.scrollTop = 0; });
      await grid.first().locator('.file-tile').tap();
    } else await grid.first().locator('.file-tile').click();
    const opened = page.getByRole('dialog', { name: 'Image viewer' });
    await opened.waitFor();
    await page.keyboard.press('Escape');
    await opened.waitFor({ state: 'hidden' });
    // Grid arrows follow actual columns and clamp to the nearest tile
    // in an incomplete row. In a list, arrows still move one file at a time.
    const focusedFile = () => page.evaluate(() => document.activeElement.closest('article')?.dataset.fileId);
    await panel.getByRole('searchbox').press('ArrowDown');
    assert.equal(await focusedFile(), '0');
    await page.keyboard.press('ArrowRight');
    assert.equal(await focusedFile(), '1');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focusedFile(), {phone:'4', tablet:'5', desktop:'7'}[name]);
    await page.keyboard.press('ArrowDown');
    assert.equal(await focusedFile(), {phone:'7', tablet:'6', desktop:'13'}[name]);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    assert.ok(await panel.getByRole('searchbox').evaluate(el => el === document.activeElement));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.down('Space');
    await peek.waitFor();
    await page.keyboard.press('ArrowRight');
    await peek.getByText('2 / 12').waitFor();
    await page.keyboard.press('ArrowRight');
    await peek.getByText('3 / 12').waitFor();
    await page.keyboard.press('ArrowLeft');
    await peek.getByText('2 / 12').waitFor();
    await peek.locator('.peek-image').evaluate(img => img.decode());
    await capture('peek-keys');
    await page.keyboard.up('Space');
    await peek.waitFor({ state: 'detached' });
    assert.equal(await opened.count(), 0);
    assert.equal(await focusedFile(), '0', 'hold preview preserves the starting tile');
    await page.keyboard.down('Space');
    await peek.waitFor();
    await page.keyboard.press('Escape');
    await peek.waitFor({ state: 'detached' });
    await page.keyboard.up('Space');
    assert.equal(await opened.count(), 0, 'Escape cancels the hold');
    assert.equal(await focusedFile(), '0');
    // A quick Space + Right can start browsing before the hold delay.
    await page.keyboard.down('Space');
    await page.keyboard.press('ArrowRight');
    await peek.getByText('2 / 12').waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.up('Space');
    await opened.getByText('2 / 12').waitFor();
    await page.keyboard.press('Escape');
    await opened.waitFor({ state: 'hidden' });
    assert.equal(await focusedFile(), '0');
    await page.keyboard.press('Space');
    await opened.waitFor();
    await page.keyboard.press('Escape');
    await opened.waitFor({ state: 'hidden' });
    // Select two files across searches and layouts. Closing the comparison
    // returns to the pair, and removal elsewhere clears only the affected slot.
    const pairSearch = panel.getByRole('searchbox');
    const pairDialog = page.getByRole('dialog', { name: 'Compare selected images' });
    await button('Choose images to compare').click();
    await button('Select Design review.png').waitFor();
    assert.equal(await panel.locator('[data-peek]').count(), 0, 'selection mode owns its image presses');
    await button('Select Design review.png').click();
    assert.ok(await button('Compare').isDisabled());
    await capture('pick');
    await pairSearch.fill('inbox');
    await button('Select Inbox on mobile.png').click();
    await capture('pair');
    await button('List view').click();
    assert.equal(await button('Remove Inbox on mobile.png').getAttribute('aria-pressed'), 'true');
    await button('Compare').click();
    await pairDialog.waitFor();
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.compare-pane img')];
      return images.length === 2 && images.every(el => el.complete && el.naturalWidth);
    });
    assert.match(await pairDialog.locator('.compare-label').first().textContent(), /Design review/);
    assert.match(await pairDialog.locator('.compare-label').last().textContent(), /Inbox on mobile/);
    await capture('chosen');
    const compareControl = name => pairDialog.getByRole('button', { name, exact: true });
    await compareControl('Slider').click();
    await compareControl('Zoom both in').click();
    await page.keyboard.press('+');
    assert.equal(await compareControl('Fit both images').textContent(), '200%');
    const swipe = async (start, end) => {
      const box = await pairDialog.locator('.compare-drag').boundingBox();
      await page.mouse.move(box.x + box.width * start, box.y + box.height * .58);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * end, box.y + box.height * .25, { steps: 5 });
      await page.mouse.up();
    };
    const matrices = () => page.evaluate(() => Array.from(document.querySelectorAll('.compare-pane img'), img => {
      const m = new DOMMatrixReadOnly(getComputedStyle(img).transform);
      return { scale: m.a, x: m.e, y: m.f };
    }));
    await swipe(.75, .6);
    const [first, second] = await matrices();
    assert.equal(first.scale, 2);
    assert.ok(first.x || first.y, 'panning moves the images');
    assert.deepEqual(first, second, 'same-size screenshots move in lockstep');
    assert.equal(await pairDialog.getByRole('slider').inputValue(), '50');
    await swipe(.5, .72);
    assert.equal(await pairDialog.getByRole('slider').inputValue(), '72');
    assert.deepEqual((await matrices())[0], first, 'dragging the divider leaves the image in place');
    await capture('zoom');
    // Tap A to lock, hold B to check the other screenshot, then release.
    // These are the same images at the same pan and zoom throughout.
    const labels = pairDialog.locator('.compare-label');
    const tapLabel = label => name === 'desktop' ? label.click() : label.tap();
    const visibleImages = () => pairDialog.evaluate(el => [...el.querySelectorAll('.compare-pane')]
      .map(node => getComputedStyle(node).opacity === '1'));
    await tapLabel(labels.first());
    assert.deepEqual(await visibleImages(), [true, false]);
    const b = await labels.last().boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    assert.deepEqual(await visibleImages(), [false, true]);
    await page.waitForTimeout(340);
    await capture('hold-b');
    await page.mouse.up();
    assert.deepEqual(await visibleImages(), [true, false]);
    await tapLabel(labels.first());
    assert.deepEqual(await visibleImages(), [true, true]);
    assert.equal(await pairDialog.getByRole('slider').inputValue(), '72');
    assert.deepEqual((await matrices())[0], first);
    await compareControl('Split view').click();
    await page.keyboard.down('b');
    assert.deepEqual(await visibleImages(), [false, true]);
    await page.keyboard.up('b');
    assert.deepEqual(await visibleImages(), [true, true]);
    assert.equal(await pairDialog.locator('.compare-pair').count(), 1);
    assert.equal((await matrices())[0].scale, 2);
    await page.keyboard.press('Shift+ArrowUp');
    await capture('zoom-split');
    await page.keyboard.press('0');
    assert.equal(await compareControl('Fit both images').textContent(), 'Fit');
    assert.deepEqual((await matrices())[0], { scale: 1, x: 0, y: 0 });
    await page.keyboard.press('Escape');
    await pairDialog.waitFor({ state: 'detached' });
    assert.ok(await button('Compare').evaluate(el => document.activeElement === el));
    await button('Remove image A, Design review.png').click();
    await button('Clear filename search').click();
    await button('Load earlier files').click();
    await button('Select ' + files[20].filename).click();
    await capture('older-pair');
    if (name === 'phone') {
      for (const [w, h] of [[320, 640], [740, 320], [width, height]]) {
        await page.setViewportSize({ width: w, height: h });
        assert.ok(await panel.evaluate(el => [el, ...el.querySelectorAll('.files-tools,.pair-tray,.files-scroll,.file-tile')].every(n => n.scrollWidth <= n.clientWidth + 1)));
        if (h === 320) await capture('pair-landscape');
      }
    }
    await button('Compare').click();
    await pairDialog.waitFor();
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm20' }),
    })), thread);
    await pairDialog.waitFor({ state: 'detached' });
    assert.equal(await button('Remove image A, ' + files[20].filename).count(), 0);
    assert.ok(await button('Remove image B, Inbox on mobile.png').isVisible());
    assert.ok(await button('Compare').isDisabled());
    await button('Cancel image selection').click();
    await button('Grid view').click();
    await button('Open Design review.png').waitFor();
    await count(14);
    const requests = reads.length;
    await button('List view').click();
    assert.equal(await button('List view').getAttribute('aria-pressed'), 'true');
    assert.match(await grid.first().locator('.file-facts').textContent(), /1200 × 630/);
    assert.doesNotMatch(await grid.nth(2).locator('.file-facts').textContent(), /1200 × 630/);
    assert.equal(await grid.last().locator('.file-name').textContent(), files[13].filename);
    console.log(name, 'visible list rows', await visible());
    assert.ok(await visible() >= 10);
    await capture('list');
    const lower = await hold(9);
    const frame = await peek.locator('.peek-image').boundingBox();
    assert.ok(frame.y + frame.height < lower.y, 'keep a lower press clear of the preview');
    await capture('peek-list');
    await release();
    if (cdp) await cdp.detach();
    if (name === 'desktop') {
      await page.keyboard.press('Control+k');
      const field = panel.getByRole('searchbox');
      const focused = locator => locator.evaluate(el => el === document.activeElement);
      assert.ok(await focused(field));
      await field.press('ArrowDown');
      assert.ok(await focused(button('Open Design review.png')));
      await page.keyboard.press('ArrowDown');
      assert.equal(await focusedFile(), '1');
      await page.keyboard.press('End');
      assert.ok(await focused(grid.last().locator('.file-tile')));
      await page.keyboard.press('Escape');
      assert.ok(await focused(field));
      await panel.locator('.files-scroll').evaluate(el => { el.scrollTop = 0; });
    }
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      assert.ok(await panel.evaluate(el => [el, ...el.querySelectorAll('.files-scroll,article,.file-tile,.file-name')].every(n => n.scrollWidth <= n.clientWidth + 1)));
      await page.setViewportSize({ width, height });
    }
    await button('Grid view').click();
    assert.equal(reads.length, requests, 'changing layout must keep loaded pages');
    if (name === 'phone') {
      for (const [w, h] of [[320, 640], [620, 780], [740, 320], [width, height]]) {
        await page.setViewportSize({ width: w, height: h });
        assert.ok(await panel.evaluate(el => [el, ...el.querySelectorAll('.files-tools,.files-scroll,.files-grid,article')].every(n => n.scrollWidth <= n.clientWidth + 1)));
      }
    }
    await button('Other files').click();
    await count(2);
    assert.equal(await panel.getByRole('link', { name: 'Download Feedback.pdf' }).getAttribute('download'), 'Feedback.pdf');
    const preview = page.getByRole('dialog', { name: 'File preview' });
    const notes = button('Preview Release notes.txt');
    await notes.focus();
    await notes.press('Enter');
    assert.equal(await preview.locator('pre').textContent(), 'Release 1.2\n\nBrowser checks passed.\n');
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'detached' });
    assert.ok(await notes.evaluate(el => document.activeElement === el), 'resume gallery after reading a file');
    await button('Images').click();
    await count(14);
    assert.equal(await grid.locator('a').count(), 0);
    const search = panel.getByRole('searchbox');
    delay = true;
    await search.fill('home');
    for (let i = 0; i < 60 && !reads.some(r => r.q === 'home'); i++) await page.waitForTimeout(30);
    assert.ok(reads.some(r => r.q === 'home' && r.kind === 'image'));
    await search.fill('inbox');
    await button('Open Inbox on mobile.png').waitFor();
    await page.waitForTimeout(600);
    assert.equal(await grid.count(), 1);
    assert.ok(await button('Open Inbox on mobile.png').isVisible());
    assert.equal(await grid.locator('mark').textContent(), 'Inbox');
    await capture('filtered');
    await button('List view').click();
    assert.equal(await grid.locator('mark').textContent(), 'Inbox');
    await button('Close files').click();
    await open(true);
    assert.equal(await button('List view').getAttribute('aria-pressed'), 'true', 'remember layout on reopen');
    await button('Grid view').click();
    await search.fill('nonexistent');
    await panel.getByText('No matching files').waitFor();
    await button('Clear filename search').click();
    await button('All').click();
    await button('Open Design review.png').waitFor();
    await count(14);

    fail = true;
    await button('Load earlier files').click();
    await button('Retry').waitFor();
    assert.equal(await grid.count(), 14);
    assert.ok(await button('Retry').evaluate(el => el.getBoundingClientRect().top < el.closest('.files-scroll').getBoundingClientRect().bottom));
    fail = false;
    await button('Retry').click();
    await count(23);
    const fileAtTop = () => panel.locator('.files-scroll').evaluate(el => {
      const top = el.getBoundingClientRect().top;
      return Array.from(el.querySelectorAll('article')).findIndex(node => node.getBoundingClientRect().bottom > top + 24);
    });
    await panel.locator('.files-scroll').evaluate(el => { el.scrollTop = Math.min(430, el.scrollHeight - el.clientHeight); });
    const active = await fileAtTop();
    const fetched = reads.length;
    await button('List view').click();
    assert.equal(await fileAtTop(), active, 'held first visible file');
    assert.equal(await grid.count(), 23);
    assert.equal(reads.length, fetched);
    await button('Grid view').click();
    await button('Open Design review.png').click();
    const viewer = page.getByRole('dialog', { name: 'Image viewer' });
    await viewer.waitFor();
    const position = viewer.locator('.viewer-count');
    assert.equal(await position.innerText(), '1 / 21');
    await page.keyboard.press('ArrowRight');
    await viewer.getByText('2 / 21').waitFor();
    await page.keyboard.press('End');
    await viewer.getByText('21 / 21').waitFor();
    const picker = viewer.locator('.viewer-picker');
    if (await picker.isVisible()) {
      assert.ok(await picker.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        const current = el.querySelector('[aria-current=true]').getBoundingClientRect();
        return current.left >= bounds.left - 1 && current.right <= bounds.right + 1;
      }));
    }
    await page.waitForTimeout(300);
    await capture('viewer');
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    assert.ok(await panel.isVisible());
    await button('Open Design review.png').click();
    await viewer.waitFor();
    const compare = viewer.getByRole('button', { name: 'Compare images' });
    const divider = viewer.getByRole('slider', { name: 'Image divider' });
    const sideBySide = viewer.getByRole('button', { name: 'Split view' });
    const stage = viewer.locator('.compare-stage');
    const left = viewer.locator('.compare-label').first();
    const right = viewer.locator('.compare-label').last();
    await compare.click();
    await stage.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.compare-pane img')].every(el => el.complete && el.naturalWidth));
    assert.equal(await divider.isVisible(), width < 700);
    assert.match(await left.textContent(), /Design review/);
    assert.match(await right.textContent(), /Inbox on mobile/);
    assert.ok(await viewer.evaluate(el => el.scrollWidth <= el.clientWidth));
    await capture('comparison');
    if (width >= 700) await viewer.getByRole('button', { name: 'Slider', exact: true }).click();
    const track = viewer.locator('.compare-drag');
    const bounds = await track.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + 20, { steps: 5 });
    await page.mouse.up();
    assert.equal(await divider.inputValue(), '70');
    await divider.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await divider.inputValue(), '69');
    for (const [key, value] of [['Home', '0'], ['End', '100']]) {
      await page.keyboard.press(key);
      assert.equal(await divider.inputValue(), value);
      assert.ok(await viewer.evaluate(el => {
        const knob = el.querySelector('.compare-knob').getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && knob.left >= 0 && knob.right <= el.clientWidth;
      }), 'the entire handle stays reachable at both ends');
    }
    await page.keyboard.down('a');
    await page.keyboard.up('a');
    assert.ok(await divider.evaluate(el => document.activeElement === el), 'preview keeps focus on the divider');
    assert.equal(await position.textContent(), '1 / 21', 'image controls are suspended during comparison');
    await sideBySide.click();
    assert.equal(await divider.count(), 0);
    await viewer.getByRole('button', { name: 'Swap images' }).click();
    assert.match(await left.textContent(), /Inbox on mobile/);
    await viewer.getByRole('button', { name: 'Compare with Home page.png' }).click();
    assert.match(await left.textContent(), /Inbox on mobile/);
    assert.match(await right.textContent(), /Home page/);
    await page.keyboard.press('Escape');
    await stage.waitFor({ state: 'hidden' });
    assert.ok(await viewer.isVisible());
    await page.waitForFunction(() => document.activeElement?.classList.contains('viewer-compare'));
    await compare.click();
    await stage.waitFor();
    // Files can arrive while the reader is comparing two earlier images.
    const arrival = (id, attachments) => ({ ...messages[0], id, body: 'New files',
      created_at: new Date(Date.now() + 60000).toISOString(),
      attachments: attachments.map((file, i) => ({ ...file, message_id: id, id: id + i, filename: 'New ' + file.filename,
        created_at: new Date(Date.now() + 60000 - i * 1000).toISOString() })),
    });
    const emit = (type, data) => page.evaluate(([type, data]) => {
      window.stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
    }, [type, data]);
    const pair = arrival('latest', files.slice(0, 2));
    await emit('message.created', { message: pair });
    await emit('message.created', { message: pair });
    await page.locator('#message-latest').waitFor();
    assert.equal(await position.textContent(), '1 / 21', 'new screenshots should not shift an open comparison');
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm9' }),
    })), thread);
    await viewer.waitFor({ state: 'hidden' });
    await count(22);
    const incoming = button('2 new files');
    await incoming.waitFor();
    const scroll = panel.locator('.files-scroll');
    const top = await scroll.evaluate(el => el.scrollTop);
    const beforeUpdate = reads.length;
    await emit('message.created', { message: arrival('transient', [files[2]]) });
    await button('3 new files').waitFor();
    await emit('message.deleted', { thread, message_id: 'transient' });
    await incoming.waitFor();
    assert.equal(await scroll.evaluate(el => el.scrollTop), top, 'live arrivals preserve the viewed page');
    assert.ok((await incoming.boundingBox()).y >= await scroll.evaluate(el => el.getBoundingClientRect().bottom - 1),
      'notification must not obstruct file links');
    await capture('arrivals');
    await incoming.click();
    await count(24);
    assert.equal(await grid.first().locator('.file-name').textContent(), 'New Design review.png');
    assert.ok(await button('Open New Design review.png').evaluate(el => el === document.activeElement));
    assert.equal(await scroll.evaluate(el => el.scrollTop), 0);
    assert.equal(await panel.locator('.file-new').count(), 2);
    await capture('revealed');
    assert.equal(reads.length, beforeUpdate, 'no refetch or loss of older files');
    await emit('message.deleted', { thread, message_id: 'latest' });
    await count(22);

    // Only matching arrivals should affect a filtered gallery.
    await button('Images').click();
    await search.fill('Inbox');
    await count(1);
    await emit('message.created', { message: arrival('filtered', [files[0], files[1], files[2]]) });
    await button('1 new file').click();
    await count(2);
    assert.equal(await grid.first().locator('.file-name').textContent(), 'New Inbox on mobile.png');
    await emit('message.deleted', { thread, message_id: 'filtered' });
    await count(1);
    await button('Clear filename search').click();
    await button('All').click();
    await button('Go to message for Design review.png').click();
    await panel.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'message-m0');

    fail = true;
    await open();
    await panel.getByText('Showing files from loaded messages only.').waitFor();
    await count(3);
    fail = false;
    await button('Retry').click();
    await button('Go to message for Home page.png').click();
    await panel.waitFor({ state: 'hidden' });
    await page.getByRole('region', { name: 'Selected archived message' }).getByText('Update for Home page.png').waitFor();
    await page.waitForTimeout(350);
    await capture('source');
    await open();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    const selected = page.getByRole('region', { name: 'Selected archived message' });
    const action = name => selected.getByRole('button', { name, exact: true });
    assert.equal(contextReads, 0);
    const archived = page.locator('#message-m3');
    const more = archived.getByRole('button', { name: 'More message actions' });
    const compact = await more.isVisible();
    if (compact) await more.click();
    const tools = compact ? page.getByRole('dialog', { name: 'Message actions' }) : archived;
    await tools.getByRole('button', { name: 'Copy message link' }).click();
    if (compact) await tools.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => window.copied), base + '/t/thread?m=m3');
    fail = true;
    await action('Show context').click();
    await action('Retry').waitFor();
    fail = false;
    await action('Retry').click();
    await action('Hide context').waitFor();
    await selected.locator('#message-reply').waitFor();
    assert.equal(await selected.locator('.msg').count(), 4);
    assert.equal(await page.locator('#message-m2').count(), 1);
    assert.equal(await page.locator('#message-deleted').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.waitForTimeout(350);
    const toast = page.locator('.toast');
    if (await toast.isVisible()) {
      const latest = page.locator('.jump-latest');
      if (await latest.isVisible()) {
        const a = await toast.boundingBox();
        const b = await latest.boundingBox();
        if (a && b) assert.ok(a.y + a.height <= b.y, 'confirmation hides Jump to latest');
      }
    }
    await capture('context');
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'reply' }),
    })), thread);
    await selected.locator('#message-reply').waitFor({ state: 'detached' });
    await action('Hide context').click();
    assert.equal(await selected.locator('.msg').count(), 1);
    await action('Show context').click();
    assert.equal(await selected.locator('.msg').count(), 3);
    assert.equal(contextReads, 4);
    await action('Return to recent conversation').click();
    await selected.waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).search, '');
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight - scrollY < 2);
    await page.goto(base + '/t/thread?m=m1');
    await page.waitForFunction(() => document.activeElement?.id === 'message-m1');
    assert.equal(await page.locator('#message-m1').count(), 1);
    assert.equal(await selected.count(), 0);
    await page.locator('#message-m1 .att-image').click();
    await viewer.waitFor();
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm1' }),
    })), thread);
    await viewer.waitFor({ state: 'hidden' });
    await page.locator('#message-m1').waitFor({ state: 'hidden' });
    fail = true;
    await page.goto(base + '/t/thread?m=m3');
    await page.getByText('Couldn’t load the linked message.').waitFor();
    fail = false;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await selected.waitFor();
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm3' }),
    })), thread);
    await selected.waitFor({ state: 'hidden' });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS thread files and images');
} finally {
  await browser.close();
  await server.close();
}
