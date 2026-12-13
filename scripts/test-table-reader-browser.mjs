#!/usr/bin/env node
// Compare Markdown tables on narrow screens without losing row labels.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-table-reader';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const message = [
  '**Benchmark results**',
  '',
  'Here’s how the last three builds compare.',
  '',
  '| Build | Median | 95th percentile | Queries per second | Notes |',
  '|:---|---:|---:|---:|:---|',
  '| v1.2.0 | 85 ms | 140 ms | 780 | Baseline |',
  '| v1.2.1 | 60 ms | 115 ms | 1,240 | Revised tokenizer |',
  '| **v1.3.0** | **30 ms** | **45 ms** | **2,190** | Exact matches first |',
  '',
  'The median is now 30 ms, down from 85 ms.',
].join('\n');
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
      if (url.pathname.endsWith('/threads/thread')) return json({ thread: { id: 'thread', title: 'Search ranking', agent: 'Codex', meta: {}, last_activity_at: now } });
      if (url.pathname.endsWith('/messages') && url.searchParams.has('after')) return json({ messages: [{ id: 'm', thread_id: 'thread', deleted: true }], has_more: false });
      if (url.pathname.endsWith('/messages')) return json({ messages: [{ id: 'm', thread_id: 'thread', sender: name === 'small' ? 'user' : 'agent', format: 'markdown', body: message, meta: {}, created_at: now }], has_more: false });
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
    const inline = page.locator('.messages .table-block');
    const viewer = page.getByRole('dialog', { name: 'Table viewer' });
    const button = (parent, name) => parent.getByRole('button', { name, exact: true });
    const expand = button(inline, 'Expand table');
    const press = async target => name === 'desktop' ? target.click() : target.tap();
    const fits = target => target.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    await expand.waitFor();
    const scroller = inline.locator('.table-scroll');
    assert.equal(await fits(scroller), width >= 640);
    assert.ok(await fits(page.locator('.messages')));
    const first = inline.locator('th').first();
    assert.ok(await first.evaluate(el => el.clientHeight < 46), 'Build broke across lines');
    await capture('inline');
    if (width < 640) {
      const x = (await first.boundingBox()).x;
      await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      assert.ok(Math.abs((await first.boundingBox()).x - x) < 1, 'row key scrolled away');
      await scroller.evaluate(el => { el.scrollLeft = 0; });
      await button(page, 'Find in thread').click();
      await page.getByRole('searchbox', { name: 'Find in thread' }).fill('tokenizer');
      await page.waitForFunction(() => document.querySelector('.table-scroll')?.scrollLeft > 0);
      await capture('found');
      await page.keyboard.press('Escape');
    }
    await press(expand);
    await viewer.waitFor();
    assert.ok(await fits(viewer));
    const cards = viewer.locator('li');
    const grid = button(viewer, 'Grid');
    const rows = button(viewer, 'By row');
    assert.equal(await rows.getAttribute('aria-pressed'), String(width < 640));
    if (width < 640) await press(grid);
    assert.equal(await viewer.locator('tbody tr').count(), 3);
    assert.equal(await viewer.locator('td').nth(1).evaluate(el => getComputedStyle(el).textAlign), 'right');
    await capture('grid');
    const compare = button(viewer, 'Compare');
    const series = viewer.locator('.table-comparison');
    const labels = () => series.locator('summary bdi:first-child').allTextContents();
    const values = () => series.locator('summary bdi:last-of-type').allTextContents();
    const choose = viewer.getByRole('combobox', { name: 'Compare column' });
    await press(compare);
    assert.deepEqual(await values(), ['85 ms', '60 ms', '30 ms']);
    await press(button(viewer, 'Next column'));
    assert.deepEqual(await values(), ['140 ms', '115 ms', '45 ms']);
    await choose.selectOption({ label: 'Queries per second' });
    await press(button(viewer, 'Sort highest first'));
    assert.deepEqual(await labels(), ['v1.3.0', 'v1.2.1', 'v1.2.0']);
    await press(series.locator('summary').nth(1));
    await series.getByText('Revised tokenizer').waitFor();
    await capture('compare');
    await press(button(viewer, 'Highest first. Sort lowest first'));
    assert.deepEqual(await values(), ['780', '1,240', '2,190']);
    await press(button(viewer, 'Lowest first. Restore original order'));
    await press(button(viewer, 'Previous column'));
    assert.equal(await choose.inputValue(), '1');
    await press(rows);
    assert.equal(await cards.count(), 3);
    assert.ok(await fits(viewer.locator('.table-scroll')));
    await capture('rows');
    const input = viewer.getByRole('textbox', { name: 'Filter rows' });
    await input.fill(' ToKeNiZeR ');
    assert.equal(await cards.count(), 1);
    await cards.getByText('Row 2').waitFor();
    await press(grid);
    assert.equal(await viewer.locator('tbody tr').count(), 1);
    await input.fill('nonexistent');
    await viewer.getByText('No matching rows').waitFor();
    await press(button(viewer, 'Clear filter'));
    assert.equal(await viewer.locator('tbody tr').count(), 3);
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    assert.ok(await expand.evaluate(el => document.activeElement === el));

    const paths = ['Search', 'Inbox', 'Settings', 'Overview', 'Results', 'Archive', 'Preview', 'Updates', 'Dispatch', 'Activity', 'Uploads', 'Reports', 'Profile', 'Refresh', 'Prompts', 'Verify'];
    const latencies = [185, 69, 85, 110, 76, 174, 136, 45, 59, 72, 193, 197, 66, 113, 34, 52];
    const report = [
      '| Route | Latency | Change | Calls per minute | Notes |',
      '| --- | ---: | ---: | ---: | --- |',
      ...paths.map((label, i) => `| ${label} | ${latencies[i]} ms | ${i ? (latencies[i] % 40 - 19) + '%' : '—'} | ${2400 - i * 113} | ${i % 2 ? 'Warm cache' : 'Cold cache'} |`),
    ].join('\n');
    const composer = page.locator('.composer textarea');
    await composer.fill(report);
    await button(page, 'Expand reply').click();
    const editor = page.getByRole('dialog', { name: 'Edit reply' });
    if (width < 760) await button(editor, 'Preview').click();
    await button(editor, 'Expand table').click();
    await viewer.waitFor();
    assert.equal(await compare.getAttribute('aria-pressed'), String(width < 640));
    if (width >= 640) await press(compare);
    assert.ok(await fits(viewer) && await fits(series));
    const heights = await series.locator('summary').evaluateAll(els => els.filter(el => el.getBoundingClientRect().bottom <= innerHeight).length);
    if (name === 'phone') assert.ok(heights >= 14, heights + ' rows in view');
    await capture('latency');
    await press(button(viewer, 'Next column'));
    await press(button(viewer, 'Sort highest first'));
    assert.equal((await values()).at(-1), '—');
    await capture('signed');
    await choose.selectOption({ label: 'Latency' });
    const size = () => series.locator('summary').filter({ hasText: 'Activity' }).locator('.metric-track span').evaluate(el => el.style.width);
    const before = await size();
    await input.fill('activity');
    assert.deepEqual(await labels(), ['Activity']);
    assert.equal(await size(), before);
    await press(button(viewer, 'Clear filter'));
    await series.locator('summary').last().focus();
    await page.keyboard.press('Tab');
    assert.ok(await grid.evaluate(el => document.activeElement === el), 'Tab escaped the table viewer');
    await viewer.locator('.table-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await press(button(viewer, 'Highest first. Sort lowest first'));
    assert.equal(await viewer.locator('.table-scroll').evaluate(el => el.scrollTop), 0);
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
    await button(editor, 'Done').click();
    await editor.waitFor({ state: 'detached' });
    const draft = [
      '| Label | | Result |',
      '| --- | --- | --- |',
      '| العربية | [Details](/details) | ' + 'x'.repeat(420) + ' |',
      '| ![Icon](/unrequested) | <button>Fake</button> | `<img src="/unrequested">` |',
      '',
      '<table><thead><tr><th>One</th><th>Two</th></tr></thead><tbody><tr><td colspan="2">Both</td></tr></tbody></table>',
    ].join('\n');
    await composer.fill(draft);
    await button(page, 'Expand reply').click();
    if (width < 760) await button(editor, 'Preview').click();
    await button(editor, 'Expand table').click();
    await viewer.waitFor();
    await press(rows);
    assert.equal(await cards.count(), 2);
    assert.equal(await compare.count(), 0);
    assert.ok(await fits(viewer.locator('.table-scroll')), 'long value overflowed cards');
    assert.equal(await cards.first().getByText('العربية').evaluate(el => getComputedStyle(el).direction), 'rtl');
    assert.equal(await cards.first().getByText('Details').getAttribute('href'), '/details');
    await cards.first().getByText('Column 2').waitFor();
    await cards.last().getByText('Icon').waitFor();
    assert.equal(await viewer.locator('img, li button').count(), 0);
    assert.equal(await viewer.locator('code').textContent(), '<img src="/unrequested">');
    await button(viewer, 'Close table viewer').click();
    assert.equal(await editor.locator('table').count(), 2);
    await button(editor, 'Done').click();
    await editor.waitFor({ state: 'detached' });
    await expand.click();
    await viewer.waitFor();
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshThread('thread'));
    await viewer.waitFor({ state: 'detached' });
    assert.equal(await inline.count(), 0, 'deleted message was left visible');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS table reader, sticky labels, search, row filtering, preview, focus and deletion');
} finally {
  await browser.close();
  await server.close();
}
