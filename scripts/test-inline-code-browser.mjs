#!/usr/bin/env node
// Exercise copying individual commands, paths and identifiers from Markdown.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inline-code';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const command = 'npm run test -- --grep "Home & activity"';
const filename = '/tmp/finalechat/artifacts/inbox/phone-home-dark.png';
const snippet = value => '`' + value + '`';
const message = [
  '## Inbox checks passed',
  'The new layout is on `main` at `a91cc84`. Open [`release notes`](/changes) for the full list.',
  'Run this check locally',
  snippet(command),
  '**Screenshots**',
  [filename, '/tmp/finalechat/artifacts/inbox/tablet-home.png'].map(snippet).join('  \n'),
  'The two files are ready to compare.',
].join('\n\n');
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900], ['small', 320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5500);
    page.on('pageerror', error => errors.push(error.message));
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
      if (url.pathname.endsWith('/threads/thread')) return json({ thread: { id: 'thread', title: 'Inbox controls', agent: 'Codex', meta: {}, last_activity_at: now } });
      if (url.pathname.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: 'thread', sender: 'agent', format: 'markdown', body: message, meta: {}, created_at: now }], has_more: false });
      return json({ questions: [], artifacts: [], resources: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.addInitScript(() => {
      window.writes = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
        if (window.denied) throw Error('Clipboard denied');
        window.writes.push(text);
      } } });
    });
    await page.goto(base + '/tests/artifacts.html?thread');
    const bubble = page.locator('.msg .bubble');
    await bubble.waitFor();
    const snippets = bubble.locator('.snippet-line');
    const commandCopy = snippets.nth(0).getByRole('button');
    const pathCopy = snippets.nth(1).getByRole('button');
    const activate = el => name === 'desktop' ? el.press('Enter') : el.tap();
    assert.equal(await bubble.getByRole('button', { name: 'Copy snippet' }).count(), 3);
    assert.equal(await bubble.locator('a code').textContent(), 'release notes');
    assert.equal(await bubble.locator('a button').count(), 0);
    assert.ok(await snippets.evaluateAll(rows => rows.every(row => {
      const button = row.querySelector('button').getBoundingClientRect();
      return row.scrollWidth <= row.clientWidth + 1 && button.width >= 44 && button.height >= 44;
    })));
    await capture('message');
    await snippets.nth(1).locator('code').click();
    assert.deepEqual(await page.evaluate(() => window.writes), []);
    await activate(pathCopy);
    await snippets.nth(1).getByRole('button', { name: 'Copied' }).waitFor();
    await capture('copied');
    await activate(commandCopy);
    assert.equal(await pathCopy.getAttribute('aria-label'), 'Copy snippet');
    assert.equal(await commandCopy.getAttribute('aria-label'), 'Copied');
    assert.deepEqual(await page.evaluate(() => window.writes), [filename, command]);
    await page.evaluate(() => { window.denied = true; });
    await activate(pathCopy);
    assert.equal(await commandCopy.getAttribute('aria-label'), 'Copy snippet');
    assert.equal(await pathCopy.getAttribute('aria-label'), 'Copy snippet');
    await page.getByRole('button', { name: 'Find in thread' }).click();
    const search = page.getByRole('searchbox', { name: 'Find in thread' });
    await search.fill(filename);
    await page.locator('[data-find-match]').waitFor();
    if (await page.evaluate(() => !!CSS.highlights)) {
      await page.waitForFunction(expected => {
        const ranges = CSS.highlights.get('thread-hit');
        return ranges && [...ranges][0].toString() === expected;
      }, filename);
    }
    await capture('find');
    // Exercise the real renderer outside the transcript too. Snippet
    // decoration must preserve literal text, and stay out of other controls.
    const sample = await page.evaluate(async () => {
      const { renderMarkdown } = await import('/src/lib/markdown.ts');
      const fragment = document.createElement('template');
      const code = value => '`' + value + '`';
      const path = '/work/<example>/資料/review & final.txt';
      const message = [code(path), code('x') + ' and ' + code('y'),
        '[' + code('link') + '](/changes)', '| Label |\n| --- |\n| ' + code('table') + ' |',
        '    fenced', '- ' + code('first item')].join('\n\n');
      const rows = mode => {
        fragment.innerHTML = renderMarkdown(message, mode);
        return [...fragment.content.querySelectorAll('.snippet-line code')].map(c => c.textContent);
      };
      return { message: rows('message'), draft: rows('draft'), document: rows('document') };
    });
    assert.deepEqual(sample, { message: ['/work/<example>/資料/review & final.txt', 'first item'], draft: [], document: [] });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS standalone snippet wrapping, touch and keyboard copy, denied clipboard, links and full path search');
} finally {
  await browser.close();
  await server.close();
}
