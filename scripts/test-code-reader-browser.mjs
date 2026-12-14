#!/usr/bin/env node
// Code stays literal when wrapped, enlarged, selected and copied.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-code-reader';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const example = [
  'const ranked = results',
  '  .filter(item => item.visible)',
  '  .map(item => ({ ...item, score: item.score + (item.title.toLowerCase() === query.toLowerCase() ? 100 : 0) }))',
  '  .sort((a, b) => b.score - a.score);',
  '',
  'return ranked.slice(0, 12);',
].join('\n');
const literal = '<img src="/unrequested"> & 3 < 4\n\n\t  indentation\n' + 'x'.repeat(480);
const wrap = s => ['```typescript', s, '```'].join('\n');
const message = ['**Search ranking**', 'Exact matches now appear before partial matches. Here’s the change.', wrap(example),
  'The benchmark now takes 30 ms.'].join('\n\n');
const snapshot = [
  'Running viewport checks for <img src="/unrequested">',
  '   Width     Navigation   Search   History',
  ...Array.from({ length: 50 }, (_, i) => '   ' + String(320 + 20 * i).padStart(4) + ' px        pass      pass      pass'),
  '', 'All 50 checks passed.', 'Choose a preview to open on the connected display before closing this session.',
  '', '  ›  1. Phone (390 × 844)', '     2. Tablet (820 × 1180)', '     3. Desktop (1366 × 900)',
  '', 'Press Enter to open the selected preview.',
].join('\n');
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900], ['small', 320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5500);
    page.on('pageerror', error => errors.push(error.message));
    let terminal = false;
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== 'GET' || url.origin !== base || url.pathname === '/unrequested') {
        errors.push(request.method() + ' ' + url.pathname);
        return route.abort();
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = data => route.fulfill({ json: data });
      const now = new Date().toISOString();
      if (url.pathname.endsWith('/threads/thread')) return json({ thread: { id: 'thread', title: 'Search ranking', agent: 'Codex', meta: {}, last_activity_at: now } });
      if (url.pathname.endsWith('/messages') && url.searchParams.has('after')) return json({ messages: [{ id: 'm', thread_id: 'thread', deleted: true }], has_more: false });
      if (url.pathname.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: 'thread', sender: 'agent', format: 'markdown',
        body: terminal ? wrap(snapshot) : message, meta: terminal ? { kind: 'relay_screen', agent: 'codex' } : {}, created_at: now }], has_more: false });
      return json({ questions: [], artifacts: [], resources: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    await page.goto(base + '/tests/artifacts.html?thread');
    const inline = page.locator('.messages .code-block');
    const viewer = page.getByRole('dialog', { name: 'Code viewer' });
    const button = (parent, name) => parent.getByRole('button', { name, exact: true });
    const expand = button(inline, 'Expand code');
    const press = async target => name === 'desktop' ? target.click() : target.tap();
    const fits = target => target.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    await expand.waitFor();
    assert.equal(await fits(inline.locator('pre')), false);
    await press(button(inline, 'Wrap lines'));
    assert.ok(await fits(inline.locator('pre')));
    await capture('wrapped');
    await press(button(inline, 'Copy code'));
    assert.equal(await page.evaluate(() => window.copied), example + '\n');
    await press(expand);
    await viewer.waitFor();
    const code = viewer.locator('pre');
    assert.equal(await code.textContent(), example + '\n');
    assert.equal(await code.locator('[data-line]').count(), 6);
    assert.ok(await fits(code));
    await capture('viewer');
    const find = viewer.getByRole('textbox', { name: 'Find text' });
    const selected = code.locator('mark[aria-current]');
    const activeInView = () => code.evaluate(el => {
      const hit = el.querySelector('mark[aria-current]').getClientRects()[0];
      const box = el.getBoundingClientRect();
      return hit.top >= box.top && hit.bottom <= box.bottom && hit.left >= box.left && hit.right <= box.right;
    });
    await press(button(viewer, 'Find text'));
    assert.ok(await find.evaluate(el => el === document.activeElement));
    await find.fill('SCORE');
    await viewer.getByText('1 / 4').waitFor();
    await find.press('Enter');
    await viewer.getByText('2 / 4').waitFor();
    assert.equal(await selected.textContent(), 'score');
    assert.equal(await code.textContent(), example + '\n');
    assert.ok(await fits(viewer));
    await capture('find');
    await find.press('Shift+Enter');
    await find.press('Shift+Enter');
    await viewer.getByText('4 / 4').waitFor();
    await press(button(viewer, 'Next match'));
    await viewer.getByText('1 / 4').waitFor();
    await press(button(viewer, 'Previous match'));
    await viewer.getByText('4 / 4').waitFor();
    await find.fill('[.*');
    await viewer.getByText('No matches').waitFor();
    assert.ok(await button(viewer, 'Next match').isDisabled());
    await find.fill('.toLowerCase()');
    await viewer.getByText('1 / 2').waitFor();
    await find.press('Enter');
    await press(button(viewer, 'Larger text'));
    assert.equal(await code.evaluate(el => getComputedStyle(el).fontSize), '16px');
    await press(button(viewer, 'Reset text size'));
    await press(button(viewer, 'Wrap lines'));
    assert.equal(await button(viewer, 'Wrap lines').getAttribute('aria-pressed'), 'false');
    if (width < 760) assert.equal(await fits(code), false);
    assert.ok(await activeInView(), 'did not follow unwrapped match');
    assert.ok(await fits(viewer));
    await page.evaluate(() => window.copied = '');
    await press(button(viewer, 'Copy'));
    assert.equal(await page.evaluate(() => window.copied), example + '\n');
    await page.keyboard.press('Escape');
    await find.waitFor({ state: 'detached' });
    assert.ok(await button(viewer, 'Find text').evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await expand.evaluate(el => document.activeElement === el), 'lost expand button focus');
    assert.equal(await button(inline, 'Wrap lines').getAttribute('aria-pressed'), 'true');
    assert.ok(await fits(inline.locator('pre')));
    await page.locator('.composer textarea').fill(wrap(literal));
    await button(page, 'Expand reply').click();
    const editor = page.getByRole('dialog', { name: 'Edit reply' });
    if (width < 760) await button(editor, 'Preview').click();
    await button(editor, 'Expand code').click();
    await viewer.waitFor();
    assert.equal(await code.textContent(), literal + '\n');
    assert.equal(await viewer.locator('img').count(), 0);
    assert.ok(await fits(code));
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await editor.isVisible(), 'closing viewer dismissed editor too');
    if (width < 760) await button(editor, 'Write').click();
    const text = editor.locator('textarea');
    await text.waitFor();
    // WebKit fill() emits two events per line. Model a bulk paste as
    // one edit, so this measures the large preview and reader themselves.
    await text.evaluate((el, value) => {
      el.setRangeText(value, 0, el.value.length, 'end');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: value }));
    }, wrap('line\n'.repeat(2200) + 'last'));
    if (width < 760) await button(editor, 'Preview').click();
    await editor.locator('pre').filter({ hasText: 'last' }).waitFor();
    await button(editor, 'Expand code').click();
    await viewer.getByText('2,201 lines').waitFor();
    assert.equal(await code.locator('[data-line]').count(), 0);
    await page.keyboard.press('Control+f');
    await find.fill('line');
    await find.press('Shift+Enter');
    await viewer.getByText('2200 / 2200').waitFor();
    assert.ok(await activeInView(), 'last match out of view');
    assert.ok(await code.locator('mark').count() <= 201);
    assert.ok(await code.evaluate(el => el.scrollTop > 10000));
    await find.fill('last');
    assert.ok(await activeInView());
    await find.press('Escape');
    await find.waitFor({ state: 'detached' });
    assert.ok(await editor.isVisible());
    await button(viewer, 'Close code viewer').click();
    await button(editor, 'Done').click();
    await editor.waitFor({ state: 'detached' });
    await expand.click();
    await viewer.waitFor();
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshThread('thread'));
    await viewer.waitFor({ state: 'detached' });
    assert.equal(await inline.count(), 0, 'deleted message was left visible');
    terminal = true;
    await page.reload();
    const panel = page.locator('.screen-card');
    const show = button(panel, 'Expand terminal snapshot');
    const reader = page.getByRole('dialog', { name: 'Terminal snapshot' });
    const output = reader.locator('pre');
    await show.waitFor();
    assert.equal(await panel.locator('pre').textContent(), snapshot.split('\n').slice(-12).join('\n'));
    await capture('screen');
    await press(button(panel, 'Copy screen'));
    assert.equal(await page.evaluate(() => window.copied), snapshot);
    await press(show);
    await reader.waitFor();
    assert.equal(await output.textContent(), snapshot);
    assert.equal(await reader.locator('img, [data-line]').count(), 0);
    const atPrompt = () => output.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 2);
    assert.ok(await atPrompt(), 'the prompt should be visible when the snapshot opens');
    await capture('prompt');
    await press(button(reader, 'Larger text'));
    assert.ok(await atPrompt());
    await press(button(reader, 'Find text'));
    await reader.getByRole('textbox').fill('viewport');
    await output.locator('mark[aria-current]').waitFor();
    assert.ok(await output.evaluate(el => el.scrollTop < 10));
    await capture('terminal-find');
    await press(button(reader, 'Close terminal snapshot'));
    await reader.waitFor({ state: 'detached' });
    assert.ok(await show.evaluate(el => el === document.activeElement));
    await press(button(page, 'Find in thread'));
    await page.getByRole('searchbox', { name: 'Find in thread' }).fill('viewport');
    await panel.locator('pre').filter({ hasText: 'viewport' }).waitFor();
    assert.equal(await panel.locator('pre').textContent(), snapshot);
    await press(show);
    await reader.waitFor();
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshThread('thread'));
    await reader.waitFor({ state: 'detached' });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS code wrapping, reader, zoom, copy, long logs, nested sheets and focus');
} finally {
  await browser.close();
  await server.close();
}
