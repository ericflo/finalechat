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
const thread = { id: 'thread', title: 'Design review', agent: 'Codex', meta: {}, unread_count: 0, pending_questions: 0, created_at: now, last_read_at: now };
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
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    let fail = false;
    let delay = false;
    const reads = [];
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      assert.equal(req.method(), 'GET');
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
      if (p === '/threads/thread/messages') return json({ messages: messages.slice(0, 3).reverse(), has_more: true });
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
    const open = async () => {
      if (width < 660) {
        await page.getByRole('button', { name: 'Thread options' }).click();
        await page.getByRole('dialog', { name: 'Thread options' }).getByRole('button', { name: 'Files and images' }).click();
      } else await page.getByRole('button', { name: 'Files and images' }).click();
      await panel.waitFor();
    };
    await open();
    const grid = panel.locator('.files-grid article');
    await grid.first().waitFor();
    await grid.first().locator('img').evaluate(el => el.decode());
    await capture('gallery');
    const count = async n => {
      await page.waitForFunction(n => document.querySelectorAll('.files-grid article').length === n, n);
    };
    await count(14);
    if (name === 'phone') {
      for (const [w, h] of [[320, 640], [620, 780], [740, 320], [width, height]]) {
        await page.setViewportSize({ width: w, height: h });
        assert.ok(await panel.evaluate(el => [el, ...el.querySelectorAll('.files-tools,.files-scroll,.files-grid,article')].every(n => n.scrollWidth <= n.clientWidth + 1)));
      }
    }
    await button('Other files').click();
    await count(2);
    assert.equal(await panel.getByRole('link', { name: 'Download Feedback.pdf' }).getAttribute('download'), 'Feedback.pdf');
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
    await capture('filtered');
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
    await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread, message_id: 'm9' }),
    })), thread);
    await viewer.waitFor({ state: 'hidden' });
    await count(22);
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
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS thread files and images');
} finally {
  await browser.close();
  await server.close();
}
