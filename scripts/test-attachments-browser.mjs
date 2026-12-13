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
const messages = [1, 3, 8].map((count, i) => ({
  id: 'm' + i, thread_id: 'thread', created_at: now, body: 'Check these images.',
  format: 'text', sender: 'agent', origin: 'token', importance: 'normal', meta: {},
  attachments: images.slice(0, count),
}));
try {
  for (const [width, height] of [[320, 680], [820, 1180], [1280, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900, serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = data => route.fulfill({ json: data });
      switch (url.pathname.replace('/api/v1/threads/thread', '')) {
        case '': return json({ thread });
        case '/messages': return json({ messages, has_more: false });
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
    const third = page.locator('.att-grid.trio');
    assert.ok(await third.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1));
    const dialog = page.getByRole('dialog', { name: 'Image viewer' });
    const button = name => dialog.getByRole('button', { name, exact: true });
    const position = dialog.locator('.viewer-count');
    const scale = dialog.locator('.viewer-fit');
    const opener = tiles.last();
    await opener.focus();
    await opener.press('Enter');
    await dialog.waitFor();
    assert.equal(await position.innerText(), '8 / 8');
    assert.equal(await dialog.getByRole('link', { name: 'Download' }).getAttribute('href'), images[7].url);
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
    assert.ok(await dialog.locator('.viewer-controls').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('Home');
    assert.equal(await position.innerText(), '1 / 8');
    await page.keyboard.press('ArrowRight');
    assert.equal(await position.innerText(), '2 / 8');
    await button('Zoom in').click();
    assert.equal(await scale.innerText(), '150%');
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
    await page.locator('.att-grid.single button').click();
    await dialog.waitFor();
    assert.equal(await position.count(), 0, 'single image needs no paging');
    await button('Close').click();
    await dialog.waitFor({ state: 'detached' });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS ' + engine + ' attachment grid, modal focus, zoom, paging, swipe and original downloads');
} finally {
  await browser.close();
  await server.close();
}
