#!/usr/bin/env node
// The expanded editor never sends. It shares the composer's current
// Markdown, including quoted text, and restores the insertion point.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-reply-editor';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const sample = [
  '## Inbox polish', '',
  'Let’s keep the question at the top and give the selected answer a little more room.', '',
  '- Check the narrow phone layout', '- Keep keyboard focus visible', '- Compare both themes on tablet', '',
  '**Before shipping**, run the browser tests and send screenshots.', '',
  '```sh', 'npm run typecheck', '```',
].join('\n');
const message = 'What should we check next?';
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900], ['small', 320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5500);
    page.on('pageerror', error => errors.push(error.message));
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
      if (url.pathname.endsWith('/threads/thread')) return json({ thread: { id: 'thread', title: 'Inbox redesign', agent: 'Codex', meta: {}, last_activity_at: now } });
      if (url.pathname.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: 'thread', sender: 'agent', format: 'text', body: message, meta: {}, created_at: now }], has_more: false });
      return json({ questions: [], artifacts: [], resources: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/tests/artifacts.html?thread');
    const tools = page.getByRole('group', { name: 'Message actions' });
    await tools.waitFor();
    const more = tools.getByRole('button', { name: 'More message actions' });
    if (await more.count()) await more.click();
    await page.getByRole('button', { name: 'Reply to message' }).click();
    const composer = page.locator('.composer textarea');
    await composer.fill(sample);
    await composer.evaluate(el => el.setSelectionRange(3, 8));
    if (name === 'desktop') await composer.press('Control+Shift+Enter');
    else await page.getByRole('button', { name: 'Expand reply' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit reply' });
    const field = sheet.getByRole('textbox', { name: 'Reply text' });
    const done = sheet.getByRole('button', { name: 'Done' });
    const preview = sheet.getByRole('region', { name: 'Markdown preview' });
    await field.waitFor();
    const avatar = await sheet.locator('.avatar').evaluate(el => ({ width: el.offsetWidth, height: el.offsetHeight }));
    assert.deepEqual(avatar, { width: 30, height: 30 }, 'header avatar size');
    const quoted = '> ' + message + '\n\n';
    assert.equal(await field.inputValue(), quoted + sample);
    assert.equal(await field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'Inbox');
    await capture('write');
    const format = async label => {
      const button = sheet.getByRole('button', { name: label, exact: true });
      if (name === 'desktop') await button.click();
      else await button.tap();
      assert.ok(await field.evaluate(el => el === document.activeElement), 'lost editor focus');
    };
    await format('Bold');
    assert.ok((await field.inputValue()).includes('## **Inbox** polish'));
    assert.equal(await field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'Inbox');
    await field.press('Control+b');
    assert.equal(await field.inputValue(), quoted + sample);
    assert.equal(await sheet.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, 'formatting overflow');

    if (width < 760) {
      // Hidden preview controls must not break the sheet's tab loop.
      await field.press('Tab');
      assert.ok(await done.evaluate(el => el === document.activeElement), 'Tab escaped the editor');
      await done.press('Shift+Tab');
      assert.ok(await field.evaluate(el => el === document.activeElement), 'Reverse Tab escaped the editor');
      await sheet.getByRole('button', { name: 'Preview' }).click();
    }
    await preview.getByRole('heading', { name: 'Inbox polish' }).waitFor();
    assert.equal(await preview.locator('li').count(), 3);
    assert.equal(await preview.locator('blockquote').innerText(), message);
    await capture('preview');
    if (width < 760) await sheet.getByRole('button', { name: 'Write' }).click();
    await field.fill(quoted + sample + '\n\n![Private](/unrequested)\n\n```\n' + 'long line '.repeat(80) + '\n```');
    if (width < 760) await sheet.getByRole('button', { name: 'Preview' }).click();
    await preview.locator('pre').nth(1).waitFor();
    assert.equal(await sheet.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    if (width < 760) await sheet.getByRole('button', { name: 'Write' }).click();
    await field.fill(quoted + sample + '\nThanks');
    if (name === 'phone') {
      await page.setViewportSize({ width: 844, height: 390 });
      await preview.waitFor();
      await capture('rotated');
    }
    await field.evaluate(el => el.setSelectionRange(el.value.length - 6, el.value.length));
    await done.click();
    await sheet.waitFor({ state: 'detached' });
    await page.waitForFunction(() => {
      const el = document.querySelector('.composer textarea');
      return el.value.slice(el.selectionStart, el.selectionEnd) === 'Thanks';
    });
    assert.equal(await composer.inputValue(), sample + '\nThanks');
    await page.getByRole('button', { name: 'Expand reply' }).click();
    await field.fill('Check mobile\nCheck tablet');
    await field.selectText();
    await format('Bulleted list');
    assert.equal(await field.inputValue(), '- Check mobile\n- Check tablet');
    await format('Bulleted list');
    assert.equal(await field.inputValue(), 'Check mobile\nCheck tablet');
    await format('Code block');
    assert.equal(await field.inputValue(), '```\nCheck mobile\nCheck tablet\n```');
    await format('Code block');
    assert.equal(await field.inputValue(), 'Check mobile\nCheck tablet');
    await field.press('Control+z');
    assert.equal(await field.inputValue(), '```\nCheck mobile\nCheck tablet\n```', 'Undo missed a toolbar change');
    await field.fill('A new start');
    await field.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    assert.equal(await composer.inputValue(), 'A new start');
    assert.equal(await page.locator('#quoted-text').count(), 0);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS expanded editor, preview, selection, rotation and quotes');
} finally {
  await browser.close();
  await server.close();
}
