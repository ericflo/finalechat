#!/usr/bin/env node
// Exercise real attachment interactions in a local thread with bundled images.
// Uses the same separate Playwright installation as test-inbox-browser.mjs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-attachments';
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const now = new Date().toISOString();
const thread = {
  id: 'thread', title: 'Image review', agent: 'Codex', meta: {}, unread_count: 0,
  pending_questions: 0, created_at: now, last_read_at: now,
};
const images = Array.from({ length: 8 }, (_, n) => ({
  id: String(n), kind: 'image', filename: `attachment-${n}-with-a-long-filename-for-small-phones.jpg`,
  width: 1200, height: 630, size: 46000, url: `/og.jpg?original=${n}`,
  thumb_url: `/og.jpg?thumb=${n}`, display_url: `/og.jpg?display=${n}`,
}));
const messages = [1, 3, 8, 2, 4, 5, 6, 7].map((count, i) => ({
  id: 'm' + i, thread_id: 'thread', created_at: now, body: 'Check these images.',
  format: 'text', sender: 'agent', origin: 'token', importance: 'normal', meta: {},
  attachments: images.slice(0, count),
}));
const tall = {
  ...images[0], id: 'tall', filename: 'Homepage.png', width: 780, height: 8826,
  size: 1354672, url: '/tall.png', display_url: '/tall-display.png', thumb_url: '/tall-thumb.png',
};
messages[0].attachments = [tall];
messages[1].attachments = [[390, 844], [820, 1180], [1366, 900]].map(([width, height], i) => ({
  ...images[i], width, height,
}));
// A half-resolution display copy must still quote the original pixel.
messages[2].attachments = images.map(image => ({
  ...image, thread_id: 'thread', message_id: 'm2', width: 2400, height: 1260, display_width: 1200, display_height: 630,
}));
for (const message of messages.slice(4)) {
  message.attachments = message.attachments.map((image, i) =>
    i % 3 ? { ...image, width: 390, height: 844 } : image);
}
messages[3].attachments[0] = { ...tall, id: 'tall-two', url: '/tall-second.png' };
try {
  for (const [width, height] of [[320, 680], [820, 1180], [1280, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900, serviceWorkers: 'block' });
    if (width === 820) await page.emulateMedia({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    let originals = 0;
    let reports = false;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (url.pathname.startsWith('/tall')) {
        if (url.pathname === tall.url && ++originals === 1) return route.abort();
        const path = process.env.FINALECHAT_TALL_SCREENSHOT;
        if (path) return route.fulfill({ path, contentType: 'image/png' });
        return route.fulfill({ contentType: 'image/svg+xml', body:
          '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="8826"><rect width="780" height="8826" fill="white"/>' +
          Array.from({length: 44}, (_, i) => `<text x="64" y="${i * 200 + 110}" font-size="56">Line ${i + 1}</text>`).join('') + '</svg>' });
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = data => route.fulfill({ json: data });
      switch (url.pathname.replace('/api/v1/threads/thread', '')) {
        case '': return json({ thread });
        case '/messages': return json({ messages: !reports ? messages : messages.map((m, index) => ({
          ...m, meta: { kind: 'relay_report', agent: 'Codex', mid_turn: true },
          body: index % 2 ? 'The gallery works on the tablet.\n\nI tested each screenshot with a keyboard.' :
            'All browser checks passed.',
          importance: index === 1 ? 'important' : 'normal',
        })), has_more: false });
        case '/questions': return json({ questions: [] });
        case '/settings': return json({ resources: [] });
        case '/artifacts': return json({ artifacts: [] });
        case '/read': return json({ ok: true });
        default: throw Error('Unexpected fixture request ' + url.pathname);
      }
    });
    await page.goto(base + '/tests/artifacts.html?thread');
    const tiles = page.locator('#message-m2 .att-image');
    await tiles.last().waitFor();
    assert.equal(await tiles.count(), 8, 'every image can open directly');
    const grids = page.locator('.att-grid');
    assert.equal(await grids.count(), 8);
    assert.ok(await grids.evaluateAll(nodes => nodes.every(el => {
      const tiles = [...el.querySelectorAll('.att-image')];
      return el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1 &&
        tiles.every(tile => tile.offsetWidth >= 44 && tile.offsetHeight >= 44);
    })), 'one through eight images all have usable, unclipped touch targets');
    const trio = page.locator('#message-m1 .att-image');
    const widths = await trio.evaluateAll(tiles => tiles.map(el => el.offsetWidth));
    assert.ok(widths[0] < widths[1] && widths[1] < widths[2], 'tiles follow the phone, tablet and desktop proportions');
    assert.ok(await trio.evaluateAll(tiles => tiles.every(tile => getComputedStyle(tile.querySelector('img')).objectFit === 'contain')));
    const portrait = page.locator('.att-grid.single');
    assert.ok((await portrait.boundingBox()).height <= 240);
    assert.equal(await portrait.getByRole('link', { name: 'Download Homepage.png' }).getAttribute('href'), tall.url);
    assert.equal(originals, 0);
    const dialog = page.getByRole('dialog', { name: 'Image viewer' });
    const button = name => dialog.getByRole('button', { name, exact: true });
    const position = dialog.locator('.viewer-count');
    const scale = dialog.locator('.viewer-fit');
    // Each message has an independent strip. Holding an image must not
    // open the viewer on release, quote the message or navigate away.
    const peek = page.locator('.file-peek');
    const start = trio.first();
    await start.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const top = await page.evaluate(() => scrollY);
    const bounds = await start.boundingBox();
    const point = { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) };
    const cdp = engine === 'chromium' && width < 900 ? await page.context().newCDPSession(page) : null;
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
    }
    await peek.getByText('1 / 3').waitFor();
    const next = { ...point, x: point.x + 108 };
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [next] });
    else await page.mouse.move(next.x, next.y);
    await peek.getByText('3 / 3').waitFor();
    assert.equal(await peek.locator('bdi').textContent(), images[2].filename);
    await peek.locator('.peek-image').evaluate(el => el.decode());
    await page.screenshot({ path: path.join(shots, width + '-message-preview.png'), animations: 'disabled' });
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await peek.waitFor({ state: 'detached' });
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.evaluate(() => scrollY), top);
    assert.equal(await page.locator('.composer textarea').inputValue(), '');
    await tiles.first().focus();
    await page.keyboard.down('Space');
    await peek.getByText('1 / 8').waitFor();
    await page.keyboard.press('ArrowRight');
    await peek.getByText('2 / 8').waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.up('Space');
    await dialog.waitFor();
    assert.equal(await position.innerText(), '2 / 8');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.ok(await tiles.first().evaluate(el => el === document.activeElement));
    const opener = tiles.last();
    await opener.focus();
    await opener.press('Enter');
    await dialog.waitFor();
    assert.equal(await position.innerText(), '8 / 8');
    assert.equal(await button('Read screenshot').count(), 0);
    assert.equal(await dialog.getByRole('link', { name: 'Download' }).getAttribute('href'), images[7].url);
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
    assert.ok(await dialog.locator('.viewer-controls').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('Home');
    assert.equal(await position.innerText(), '1 / 8');
    await page.keyboard.press('ArrowRight');
    assert.equal(await position.innerText(), '2 / 8');
    if (width === 820) {
      // Even without visible motion, advancing across the strip must
      // release previously visible slides after the transition.
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelectorAll('.viewer-slide').length === 3);
      await page.keyboard.press('ArrowLeft');
      await page.waitForFunction(() => document.querySelectorAll('.viewer-slide').length === 3);
    }
    await button('Zoom in').click();
    assert.equal(await scale.innerText(), '150%');
    await button('Compare images').click();
    const comparison = dialog.locator('.image-comparison');
    await comparison.waitFor();
    await button('Split view').click();
    if (width === 320) {
      const capture = async name => {
        const file = path.join(shots, name + '.png');
        await page.screenshot({ path: file, animations: 'disabled' });
        console.log(file);
      };
      assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth));
      await capture('narrow-compare');
      await page.setViewportSize({ width: height, height: width });
      await button('Slider').click();
      const divider = dialog.getByRole('slider');
      const bounds = await dialog.locator('.compare-drag').boundingBox();
      await page.touchscreen.tap(bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.5);
      assert.equal(await divider.inputValue(), '25');
      assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
      await capture('landscape-compare');
      await page.setViewportSize({ width, height });
    }
    await button('Done').click();
    assert.equal(await scale.innerText(), '150%', 'comparison preserves zoom');
    assert.equal(await position.innerText(), '2 / 8');
    await button('Zoom out').click();
    assert.equal(await scale.innerText(), 'Fit');
    await page.keyboard.press('=');
    assert.equal(await scale.innerText(), '150%');
    // At 150% a landscape image still has space above and below it on
    // a portrait phone. Dragging vertically must not lose it in that space.
    if (width === 320) {
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowRight');
      const current = dialog.locator('.viewer-slide[aria-hidden="false"] img:not(.viewer-thumb)');
      const offset = await current.evaluate(el => {
        const matrix = new DOMMatrixReadOnly(el.style.transform);
        return [matrix.m41, matrix.m42];
      });
      assert.deepEqual(offset, [-80, 0]);
    }
    await page.keyboard.press('0');
    assert.equal(await scale.innerText(), 'Fit');
    await button('Previous image').click();
    assert.equal(await position.innerText(), '1 / 8');
    if (width >= 820) {
      await button('Show ' + images[6].filename).click();
      assert.equal(await position.innerText(), '7 / 8');
      assert.equal(await dialog.locator('.viewer-slide').count(), 3);
    } else {
      assert.equal(await dialog.locator('.viewer-picker').isVisible(), false);
      await dialog.locator('.viewer-track').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      const body = await dialog.locator('.viewer-body').boundingBox();
      const y = body.y + body.height / 2;
      await page.mouse.move(width - 20, y);
      await page.mouse.down();
      await page.mouse.move(12, y, { steps: 10 });
      await page.mouse.up();
      assert.equal(await position.innerText(), '2 / 8', 'drag to next image');
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.ok(await opener.evaluate(el => el === document.activeElement), 'return to thumbnail');
    const composer = page.locator('.composer textarea');
    const draft = "Could we move this?";
    await composer.fill(draft);
    await opener.click();
    const image = dialog.locator('.viewer-slide[aria-hidden=false] img:not(.viewer-thumb)');
    await image.evaluate(img => img.decode());
    await button('Zoom in').click();
    await image.evaluate(img => Promise.all(img.getAnimations().map(a => a.finished)));
    const before = await image.boundingBox();
    const reply = button('Reply to image');
    await reply.click();
    const output = dialog.locator('.image-reply output');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ArrowDown');
    assert.equal(await output.innerText(), '1210, 631 px');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement?.matches('.viewer-reply'));
    assert.equal(await position.innerText(), '8 / 8');
    assert.equal(await scale.innerText(), '150%');
    assert.deepEqual(await image.boundingBox(), before);
    assert.equal(await page.locator('#quoted-text').count(), 0);
    await reply.click();
    const x = Math.round(before.x + before.width * .32);
    const y = Math.round(before.y + before.height * .4);
    if (width < 900) {
      await page.touchscreen.tap(width / 2, 70);
      assert.equal(await output.innerText(), 'Whole image', 'ignore the black margin');
      await page.touchscreen.tap(x, y);
    } else {
      await page.mouse.move(x + 22, y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 3 });
      await dialog.locator('.point-loupe').waitFor();
      await page.mouse.up();
    }
    const coords = (await output.innerText()).match(/\d+/g).map(Number);
    assert.ok(Math.abs(coords[0] - 768) < 4 && Math.abs(coords[1] - 504) < 4, 'original coordinates ' + coords);
    await button('Clear').click();
    await button('Quote image').waitFor();
    await page.mouse.click(x, y);
    const spot = (await output.innerText()).replace(' px', '');
    await button('Quote point').click();
    const preview = page.locator('#quoted-text button bdi');
    await preview.waitFor();
    const exactQuote = 'Image 8 · ' + images[7].filename + ' · (' + spot + ') px from top left · 2400 × 1260';
    assert.equal(await preview.textContent(), images[7].filename);
    assert.equal(await page.locator('#quoted-text button').getAttribute('aria-label'), 'View original message — ' + exactQuote);
    const caption = page.locator('.reply-image-label span');
    assert.equal(await caption.innerText(), '8 / 8 · ' + spot + ' px');
    assert.ok(await caption.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await page.locator('.reply-preview').evaluate(el => el.offsetHeight <= 46));
    assert.equal(await composer.inputValue(), draft);
    assert.ok(await composer.evaluate(el => el === document.activeElement));
    const source = page.getByRole('dialog', { name: 'Original message' });
    const detail = source.locator('.quoted-image');
    const [px, py] = spot.split(', ').map(Number);
    const verifyMark = async (target, ring) => {
      await ring.evaluate(el => Promise.all(el.parentElement.getAnimations({ subtree: true }).map(a => a.finished)));
      const bounds = await target.boundingBox();
      const dot = await ring.boundingBox();
      const cx = dot.x + dot.width / 2, cy = dot.y + dot.height / 2;
      assert.ok(Math.abs(cx - bounds.x - bounds.width * (px + .5) / 2400) < 1);
      assert.ok(Math.abs(cy - bounds.y - bounds.height * (py + .5) / 1260) < 1);
      assert.ok(cx > 0 && cx < width && cy > 0 && cy < height, 'point remains visible');
    };
    await verifyMark(page.locator('#quoted-text img'), page.locator('#quoted-text .image-marker'));
    await preview.click();
    await detail.locator('img').evaluate(img => img.decode());
    await verifyMark(detail.locator('img'), detail.locator('.image-marker'));
    await detail.click();
    await dialog.waitFor();
    assert.equal(await position.innerText(), '8 / 8');
    await verifyMark(image, dialog.locator('.image-marker'));
    for (let n = 0; n < 4; n++) await page.keyboard.press('+');
    await verifyMark(image, dialog.locator('.image-marker'));
    await button('Previous image').click();
    assert.equal(await dialog.locator('.viewer-slide[aria-hidden=false] .image-marker').count(), 0);
    await button('Close').click();
    await source.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByLabel('Edit quote').click();
    assert.equal(await composer.inputValue(), '> ' + exactQuote + '\n\n' + draft);
    await composer.fill(draft);
    await opener.click();
    await reply.click();
    await button('Quote image').click();
    await preview.waitFor();
    assert.equal(await preview.textContent(), images[7].filename);
    assert.equal(await page.locator('#quoted-text .image-marker').count(), 0);
    assert.equal(await composer.inputValue(), draft);
    await page.getByLabel('Remove quote').click();
    await composer.fill('');
    await page.locator('#message-m3 .att-image').last().click();
    await button('Compare images').click();
    await dialog.locator('.compare-stage').waitFor();
    assert.equal(await dialog.locator('.compare-label').first().locator('small').textContent(), '2 of 2');
    assert.equal(await dialog.locator('.compare-label').last().locator('small').textContent(), '1 of 2');
    assert.equal(await dialog.locator('.compare-picker').count(), 0);
    await button('Split view').click();
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.compare-pane img')];
      return images.length === 2 && images.every(el => el.complete && el.naturalWidth);
    });
    for (let step = 0; step < 6; step++) await page.keyboard.press('+');
    assert.equal(await button('Fit both images').textContent(), '800%');
    assert.equal(await button('Zoom both in').getAttribute('aria-disabled'), 'true');
    // One landscape image, one long page. Both should land exactly on
    // the selected edge despite the very different distances travelled.
    for (const edge of ['End', 'Home']) {
      await page.keyboard.press('Shift+' + edge);
      const offsets = await page.evaluate(() => Array.from(document.querySelectorAll('.compare-pane img'), img => {
        const { clientHeight, clientWidth } = img.parentElement;
        const overflow = Math.min(clientHeight, clientWidth * img.naturalHeight / img.naturalWidth) * 8 - clientHeight;
        return { overflow, translation: new DOMMatrixReadOnly(getComputedStyle(img).transform).f };
      }));
      for (const { overflow, translation } of offsets) {
        assert.ok(overflow > 0);
        assert.ok(Math.abs(translation - (edge === 'End' ? -1 : 1) * overflow / 2) < 1, JSON.stringify({ width, edge, offsets }));
      }
    }
    await button('Fit both images').click();
    await button('Done').click();
    await button('Previous image').click();
    await button('Read screenshot').waitFor();
    assert.ok(await dialog.locator('.viewer-bar').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.screenshot({ path: path.join(shots, width + '-gallery.png'), animations: 'disabled' });
    await button('Read screenshot').click();
    await dialog.locator('.screenshot-scroll img').waitFor();
    await page.keyboard.press('ArrowRight');
    await button('Back to image').click();
    assert.equal(await position.innerText(), '1 / 2');
    await button('Close').click();
    await page.locator('.att-grid.single button').click();
    await dialog.waitFor();
    assert.equal(await position.count(), 0, 'single image needs no paging');
    assert.equal(await button('Compare images').count(), 0);
    const captureTall = async state => {
      const file = path.join(shots, width + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const current = dialog.locator('.viewer-slide[aria-hidden="false"] img:not(.viewer-thumb)');
    await current.evaluate(el => el.decode());
    await captureTall('tall');
    const read = button('Read screenshot');
    await button('Zoom in').click();
    assert.equal(originals, 0, 'reading is opt-in');
    await read.click();
    await button('Try again').waitFor();
    await captureTall('retry');
    await button('Try again').click();
    const scroll = dialog.getByRole('region', { name: 'Full screenshot' });
    const slider = dialog.getByRole('slider', { name: 'Screenshot position' });
    await scroll.locator('img').waitFor();
    assert.ok(await scroll.evaluate(el => el === document.activeElement && el.scrollTop === 0));
    await captureTall('read');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('.screenshot-scroll').scrollTop > 0);
    await button('Bottom of screenshot').click();
    await page.waitForFunction(() => document.querySelector('.screenshot-reader input').value === '100');
    await captureTall('bottom');
    await button('Top of screenshot').click();
    await page.waitForFunction(() => document.querySelector('.screenshot-reader input').value === '0');
    await slider.fill('44');
    await page.waitForFunction(() => document.querySelector('.screenshot-reader input').value === '44');
    const atMiddle = () => page.waitForFunction(() => {
      const el = document.querySelector('.screenshot-scroll');
      return Math.abs(el.scrollTop / (el.scrollHeight - el.clientHeight) - 0.44) < 0.01;
    });
    await atMiddle();
    await captureTall('middle');
    await page.setViewportSize({ width: height, height: width });
    await atMiddle();
    await captureTall('rotated');
    await page.setViewportSize({ width, height });
    await atMiddle();
    await page.keyboard.press('Escape');
    await read.waitFor();
    assert.equal(await scale.innerText(), '150%');
    await page.waitForFunction(() => document.activeElement?.classList.contains('viewer-read'));
    await button('Close').click();
    await dialog.waitFor({ state: 'detached' });

    reports = true;
    await page.reload();
    const cards = page.locator('.report-card');
    await cards.nth(7).waitFor();
    for (const card of await cards.all()) {
      const layout = await card.evaluate(el => {
        const files = el.querySelector('.report-files').getBoundingClientRect();
        const line = el.querySelector('.report-line').getBoundingClientRect();
        const actions = el.querySelector('.message-footer').getBoundingClientRect();
        const clear = box => box.right <= files.left + 1 || box.bottom <= files.top + 1;
        const valid = [...el.querySelectorAll('.att-image')].every(tile => {
          tile.scrollIntoView({ block: 'center', behavior: 'instant' });
          const r = tile.getBoundingClientRect();
          return r.width >= 44 && r.height >= 44 &&
            tile.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        });
        return { valid, clear: clear(line) && clear(actions), side: files.left >= line.right - 1,
          fits: el.scrollWidth <= el.clientWidth + 1 };
      });
      assert.deepEqual(layout, { valid: true, clear: true, side: width >= 820, fits: true });
    }
    const report = page.locator('#message-m1');
    await report.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await captureTall('reports');
    const compareReport = report.getByRole('button', { name: 'Compare', exact: true });
    assert.equal(await cards.first().getByRole('button', { name: 'Compare', exact: true }).count(), 0);
    const scrollBefore = await page.evaluate(() => scrollY);
    const reportDialog = page.getByRole('dialog', { name: 'Compare selected images' });
    await compareReport.click();
    await reportDialog.waitFor();
    assert.equal(await reportDialog.locator('.compare-strip button').count(), 3);
    await reportDialog.locator('.compare-strip button').last().click();
    assert.match(await reportDialog.locator('.compare-label').last().innerText(), /attachment-2/);
    await captureTall('report-compare');
    await reportDialog.getByRole('button', { name: 'Done' }).click();
    await reportDialog.waitFor({ state: 'detached' });
    assert.ok(await compareReport.evaluate(el => document.activeElement === el));
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - scrollBefore) < 2);
    await compareReport.press('Enter');
    await reportDialog.waitFor();
    await page.keyboard.press('Escape');
    await reportDialog.waitFor({ state: 'detached' });
    assert.equal(await dialog.count(), 0);
    await trio.nth(1).click();
    await dialog.waitFor();
    assert.equal(await position.innerText(), '2 / 3');
    await button('Close').click();
    await dialog.waitFor({ state: 'detached' });
    await report.locator('.report-toggle').click();
    await report.locator('.report-body').waitFor();
    assert.ok(await report.evaluate(el => el.querySelector('.report-body').getBoundingClientRect().bottom <=
      el.querySelector('.att-grid').getBoundingClientRect().top + 1));
    await report.locator('.show-less').click();

    // Match the space left by a tablet sidebar. In Transcript the footer
    // has display:contents, so check the actual sender/time button.
    if (width === 820) await page.setViewportSize({ width: 530, height });
    for (const mode of ['Bubbles', 'Transcript']) {
      await page.evaluate(value => {
        localStorage.setItem('fc.chatLayout', value);
        window.dispatchEvent(new StorageEvent('storage', { key: 'fc.chatLayout', newValue: value }));
      }, mode);
      await page.locator(mode === 'Transcript' ? '.messages.transcript' : '.messages:not(.transcript)').waitFor();
      const fits = await cards.evaluateAll((rows, side) => rows.every(row => {
        const line = row.querySelector('.report-line').getBoundingClientRect();
        const gallery = row.querySelector('.report-files').getBoundingClientRect();
        if ((gallery.left >= line.right - 1) !== side || row.scrollWidth > row.clientWidth + 1) return false;
        const targets = [...row.querySelectorAll('.message-action, .report-compare, .att-image, .report-content')];
        const boxes = targets.map(el => el.getBoundingClientRect());
        return boxes.every((a, i) => boxes.slice(i + 1).every(b =>
          a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1));
      }), width >= 820);
      assert.ok(fits, mode + ' separates byline, text, controls and previews');
      await report.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await captureTall('gallery-' + mode);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS ' + engine + ' attachment grid, modal focus, zoom, paging, swipe, original downloads and scrollable screenshots');
} finally {
  await browser.close();
  await server.close();
}
