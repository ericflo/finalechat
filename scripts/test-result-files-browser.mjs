#!/usr/bin/env node
// Open a screenshot, compare it or read an attached log without leaving a search.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-result-files';
const samples = process.env.FINALECHAT_GALLERY_FIXTURES;
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const user = { id: 'u1', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
const errors = [];
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const messages = [
  ['Inbox redesign', 'The new inbox keeps replies visible under each thread summary.', ['Inbox on phone.png', 'Inbox on tablet.png']],
  ['Release checklist', 'The inbox is ready to ship. I’ve attached the test output and review notes.', ['inbox-tests.log', 'Review notes.pdf']],
  ['Project navigation', 'A wider layout for the inbox and the new session switcher.', ['Desktop inbox.png', 'Thread sidebar.png']],
].map(([title, preview, names], i) => ({
  id: 'm'+i, thread_id: 't'+i, title, preview, sender: 'agent', origin: 'token', agent: ['Codex', 'Claude Code', 'eagent'][i],
  created_at: ago(20 + 215 * i), filenames: names, saved: true,
  attachments: names.map((filename, n) => {
    const id = String(i === 0 ? n + 1 : i === 2 ? n + 3 : n + 5);
    const url = '/api/v1/attachments/' + id;
    return { id, url, filename, thread_id: 't'+i, message_id: 'm'+i, size: 9512, created_at: ago(20 + 215 * i),
      ...(i === 1 ? { kind: 'file', content_type: n ? 'application/pdf' : 'text/plain' }
        : { kind: 'image', content_type: 'image/png', thumb_url: url + '/thumb', display_url: url + '/display' }) };
  }),
}));
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(5500);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
    });
    const fetched = [];
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      assert.equal(req.method(), p === '/messages/search' ? 'POST' : 'GET');
      assert.ok(!p.startsWith('/threads/'), 'opening a result file must not open or mark the thread read');
      const json = data => route.fulfill({ json: data });
      if (p === '/auth/status') return json({ user, authenticated: true, attachments_enabled: true });
      if (p === '/me') return json({ user, counts: { unread_threads: 3 }, attachments_enabled: true });
      if (p === '/messages/m0') return json({ message: {
        ...messages[0], format: 'markdown', body: '**The new inbox** keeps replies visible under each thread summary.\n\n' +
          'The phone version keeps the last reply in view and the tablet adds a second column. Both use the same shortcuts.',
      } });
      if (p === '/saved-messages' || p === '/messages/search') {
        const saved = p === '/saved-messages';
        const files = saved ? url.searchParams.get('with_files') === '1' : req.postDataJSON().with_files;
        return json({ messages: messages.map(m => ({ ...m, attachments: files ? m.attachments : undefined,
          saved_at: saved ? m.created_at : undefined })) });
      }
      if (p.startsWith('/attachments/')) {
        fetched.push(p);
        if (p === '/attachments/5') return route.fulfill({ body: 'PASS inbox navigation\nPASS reply delivery\n' });
        if (p === '/attachments/3/thumb') return route.fulfill({ status: 503 });
        assert.match(p, /^\/attachments\/[1-4]\/(thumb|display)$/);
        if (samples) return route.fulfill({ path: path.join(samples, p.split('/')[2] + '.png'), contentType: 'image/png' });
        return route.fulfill({ path: path.join(root, 'web/public/og.jpg'), contentType: 'image/jpeg' });
      }
      return json({ threads: [], sessions: [], questions: [], resources: [], connectors: [] });
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const images = page.locator('.result-image');
    const viewer = page.getByRole('dialog', { name: 'Image viewer' });
    await page.goto(base + '/saved');
    await page.locator('.saved-files').first().waitFor();
    assert.deepEqual(fetched, []);
    const reader = page.getByRole('region', { name: 'Message reader' });
    await button('Read results').click();
    await reader.getByText('The new inbox', { exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.result-reader .att-image img')].filter(el => el.naturalWidth).length === 2);
    await reader.locator('.att-image img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    await capture('reader');
    await reader.locator('.att-image').nth(1).click();
    await viewer.locator('.viewer-title').getByText('Inbox on tablet.png').waitFor();
    await page.keyboard.press('ArrowLeft');
    await viewer.locator('.viewer-title').getByText('Inbox on phone.png').waitFor();
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await reader.isVisible());
    await button('Close reader').click();
    await reader.waitFor({ state: 'detached' });
    fetched.length = 0;
    await button('With files').click();
    await images.nth(3).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.result-image img')].slice(0,2).every(img => img.naturalWidth));
    assert.ok(fetched.length && fetched.every(p => p.endsWith('/thumb')));
    await capture('saved');
    await images.nth(1).focus();
    await page.keyboard.press('Enter');
    await viewer.waitFor();
    await viewer.locator('.viewer-title').getByText('Inbox on tablet.png').waitFor();
    await page.keyboard.press('ArrowLeft');
    await viewer.locator('.viewer-title').getByText('Inbox on phone.png').waitFor();
    await button('Compare images').click();
    await page.locator('.viewer img').first().waitFor({ state: 'attached' });
    await capture('compare');
    await page.keyboard.press('Escape');
    await button('Compare images').waitFor();
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await images.nth(1).evaluate(el => el === document.activeElement));
    await button('Preview inbox-tests.log').click();
    await page.getByText(/PASS reply delivery/).first().waitFor();
    await capture('log');
    await button('Close file preview').click();
    assert.equal(await page.getByRole('link', { name: 'Download Review notes.pdf' }).getAttribute('download'), 'Review notes.pdf');
    await images.nth(2).scrollIntoViewIfNeeded();
    await images.nth(2).getByText('Open image').waitFor();
    await images.nth(2).click();
    await viewer.waitFor();
    await viewer.locator('.viewer-title').getByText('Desktop inbox.png').waitFor();
    await page.waitForFunction(() => document.querySelector('.viewer-slide[aria-hidden="false"] img:not(.viewer-thumb)')?.naturalWidth);
    await button('Close').click();
    assert.equal(new URL(page.url()).pathname, '/saved');

    await page.goto(base + '/search');
    const input = page.getByRole('searchbox', { name: 'Search messages and filenames' });
    await input.fill('inbox');
    await button('With files').click();
    await images.nth(3).waitFor();
    await images.first().locator('mark').waitFor();
    await page.waitForFunction(() => document.querySelector('.result-image img').naturalWidth);
    await capture('search');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 640 });
      await capture('small');
    }
    assert.ok(await page.locator('.saved-page,.result-files,.result-image,.result-file').evaluateAll(els =>
      els.every(el => el.scrollWidth <= el.clientWidth + 1)));
    await images.first().click();
    await viewer.waitFor();
    await page.evaluate(() => window.stream.dispatchEvent(new MessageEvent('message.deleted', {
      data: JSON.stringify({ thread: { id: 't0' }, message_id: 'm0' }),
    })));
    await viewer.waitFor({ state: 'detached' });
    assert.equal(await images.count(), 2);
    assert.equal(await input.inputValue(), 'inbox');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS result thumbnails, comparison, text preview, download link, read state and live deletion');
} finally {
  await browser.close();
  await server.close();
}
