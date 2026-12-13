#!/usr/bin/env node
// Exercise long messages as text reflows, including links and attachments.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-long-message';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const message = [
  '## Release notes',
  'We tested the new inbox on three devices, from a small phone to a widescreen laptop.',
  '**Faster browsing**',
  'The inbox now remembers your position. Open a conversation, read the latest messages, and return to the same spot in your list.',
  'Unread threads stay easy to find, even when a busy agent posts several updates in a row.',
  '**Better search**',
  'Try typing the name of a project, folder, or branch. You can also find messages from older conversations in the archive.',
  'Use the arrow keys to browse search results and press Enter to open a conversation.',
  '**Small screens**',
  'When a phone is in landscape, the controls stay within reach. Open a preview to read the notes, zoom screenshots, and compare different versions side by side.',
  'All three browsers passed the release checks. The complete results are in the attached file.',
  '[Review the full changelog](/changes)',
].join('\n\n');
const file = {
  id: 'file', message_id: 'm', thread_id: 'thread', filename: 'release-notes.md', url: '/api/v1/attachments/file',
  size: 12250, content_type: 'text/markdown', kind: 'file', created_at: new Date().toISOString(),
};
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900], ['small', 320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5500);
    page.on('pageerror', error => errors.push(error.message));
    let body = message;
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== 'GET' || url.origin !== base) {
        errors.push(request.method() + ' ' + url.pathname);
        return route.abort();
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = data => route.fulfill({ json: data });
      const now = new Date().toISOString();
      if (url.pathname.endsWith('/threads/thread')) return json({ thread: { id: 'thread', title: 'Release notes', agent: 'Codex', meta: {}, last_activity_at: now } });
      if (url.pathname.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: 'thread', sender: 'agent', format: 'markdown', body, attachments: [file], meta: {}, created_at: now }], has_more: false });
      return json({ questions: [], artifacts: [], resources: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/tests/artifacts.html?thread');
    const bubble = page.locator('.msg .bubble');
    const read = bubble.getByRole('button', { name: 'Read full message' });
    const less = bubble.getByRole('button', { name: 'Show less' });
    const link = bubble.getByRole('link', { name: 'Review the full changelog' });
    const resize = width => page.setViewportSize({ width, height });
    await bubble.waitFor();
    if (width > 500) {
      assert.equal(await read.count(), 0);
      await capture('wide');
      await resize(360);
    }
    await read.waitFor();
    assert.equal(await read.getAttribute('aria-expanded'), 'false');
    const bounds = await read.boundingBox();
    assert.ok(bounds.height >= 44);
    assert.ok(bounds.y + bounds.height <= (await bubble.getByText(file.filename).boundingBox()).y);
    await capture('folded');
    await resize(1200);
    await read.waitFor({ state: 'detached' });
    assert.equal(await bubble.locator('.message-excerpt').count(), 0);
    await resize(340);
    await read.waitFor();
    if (name === 'desktop') await read.click();
    else await read.tap();
    await less.waitFor();
    assert.equal(await less.getAttribute('aria-expanded'), 'true');
    await capture('expanded');
    await resize(1200);
    await less.waitFor({ state: 'detached' });
    await resize(340);
    await less.waitFor();
    await less.click();
    await read.waitFor();
    await read.focus();
    if (engine === 'webkit') await link.focus();
    else await page.keyboard.press('Shift+Tab');
    await less.waitFor();
    await page.waitForFunction(() => {
      const active = document.activeElement;
      const rect = active.getBoundingClientRect();
      return active.matches('.body a') && rect.top >= 55 && rect.bottom <= innerHeight - 60;
    });
    assert.ok(await link.evaluate(el => el === document.activeElement));
    await capture('focused');
    await less.click();
    await read.waitFor();
    await page.getByRole('button', { name: 'Find in thread' }).click();
    await page.getByRole('searchbox', { name: 'Find in thread' }).fill('changelog');
    await less.waitFor();
    await page.locator('[data-find-match]').waitFor();
    await capture('search');

    // Switch back to the original width and use a message taller than
    // the viewport. Actions should stay in reach without covering text.
    body = Array(5).fill(message).join('\n\n');
    await resize(width);
    await page.evaluate(() => localStorage.setItem('fc.chatLayout', 'Transcript'));
    await page.reload();
    const byline = page.locator('.transcript-line .message-more');
    await read.click();
    await less.waitFor();
    await bubble.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.waitForFunction(() => document.querySelector('.bubble').getBoundingClientRect().top < -100);
    const header = await page.locator('.topbar').boundingBox();
    const pos = await byline.boundingBox();
    assert.ok(Math.abs(pos.y - header.y - header.height) <= 1, JSON.stringify({ name, pos, header }));
    assert.ok(pos.x + pos.width <= (await bubble.boundingBox()).x + 1);
    const before = await bubble.boundingBox();
    const hover = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))').matches);
    const tools = page.locator('.byline-tools');
    if (hover) {
      await page.mouse.move(width / 2, height / 2);
      await tools.getByRole('button', { name: 'Reply to message' }).waitFor();
      assert.equal(await tools.evaluate(el => getComputedStyle(el).opacity), '1');
      assert.ok((await tools.boundingBox()).y >= pos.y + pos.height - 1);
      assert.deepEqual(await bubble.boundingBox(), before);
    } else {
      assert.equal(await tools.count(), 0);
    }
    await capture('byline');
    await byline.click();
    await page.getByRole('dialog', { name: 'Message actions' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.ok(Math.abs((await bubble.boundingBox()).y - before.y) <= 1);
    if (hover) {
      await tools.getByRole('button', { name: 'Reply to message' }).click();
      assert.equal(await page.locator('#quoted-text').innerText(), 'Release notes');
      assert.equal(await page.locator('.composer textarea').inputValue(), '');
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS responsive folding, attachment order, link focus, sticky bylines and transcript replies');
} finally {
  await browser.close();
  await server.close();
}
