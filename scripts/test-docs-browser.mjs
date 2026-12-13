#!/usr/bin/env node
// Exercise the document viewer using repository markdown and a fake clipboard.
// Uses the same separate Playwright installation as test-home-browser.mjs.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-docs';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block',
      colorScheme: engine === 'webkit' ? 'dark' : 'light',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    let fail = false;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      assert.equal(req.method(), 'GET');
      if (url.pathname === '/api/v1/auth/status') return route.fulfill({ json: { authenticated: false, signup: 'open' } });
      if (req.headers().accept === 'text/markdown') {
        if (fail) return route.fulfill({ status: 503 });
        const file = { '/api/': 'docs/API.md', '/AGENTS.md': 'AGENTS.md', '/privacy.md': 'docs/PRIVACY.md', '/terms.md': 'docs/TERMS.md' }[url.pathname];
        return route.fulfill({ body: await readFile(path.join(root, file)), contentType: 'text/markdown' });
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const visibleHeading = async id => {
      await page.waitForFunction(id => {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        const header = document.querySelector('.topbar').getBoundingClientRect().bottom;
        return top >= header && top <= header + 32;
      }, id);
    };
    await page.goto(base + '/api/');
    const first = page.locator('.code-block').first();
    await first.waitFor();
    await capture('reference');
    await first.getByRole('button', { name: 'Copy code' }).click();
    await first.getByRole('button', { name: 'Copied' }).waitFor();
    assert.equal(await page.evaluate(() => window.copied), await first.locator('pre').textContent());
    const compact = width < 930;
    const menu = page.getByRole('button', { name: 'Contents' });
    if (compact) await menu.click();
    const filter = page.getByRole('searchbox', { name: 'Filter sections' });
    await filter.fill('no-such-heading');
    await page.getByText('No matching sections.').waitFor();
    await filter.press('Escape');
    assert.equal(await filter.inputValue(), '');
    await filter.fill('post /threads');
    await capture('contents');
    const nav = page.getByRole('navigation', { name: 'Document sections' });
    await nav.getByText('POST /threads/{ref}/activity', { exact: true }).click();
    await visibleHeading('post-threadsrefactivity');
    await page.getByRole('button', { name: 'Copy link' }).click();
    assert.equal(await page.evaluate(() => window.copied), base + '/api/#post-threadsrefactivity');
    await capture('endpoint');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      const overflow = await page.locator('.table-scroll, .md pre').evaluateAll(tables =>
        tables.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.querySelector('thead')?.innerText || 'code'));
      assert.deepEqual(overflow, []);
      await page.setViewportSize({ width, height });
    }
    await page.goBack();
    await page.waitForFunction(() => !location.hash && scrollY < 4);
    await page.locator('.md a[href="#limits"]').first().click();
    await visibleHeading('limits');
    await page.reload();
    await visibleHeading('limits');
    assert.deepEqual(await page.locator('.md a[href^="#"]').evaluateAll(all => all.filter(a => !document.getElementById(a.hash.slice(1))).map(a => a.hash)), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

    fail = true;
    await page.goto(base + '/agents');
    await page.getByText('Couldn’t load this document.').waitFor();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.locator('.md #authentication').waitFor();
    if (compact) await menu.click();
    await filter.fill('screenshots');
    await filter.press('Enter');
    await visibleHeading('screenshots-and-files');
    await capture('guide');
    for (const path of ['/privacy', '/terms']) {
      await page.goto(base + path);
      await page.locator('.md h2').first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS docs filters, navigation, direct links, code copy, retry and wrapping');
} finally {
  await browser.close();
  await server.close();
}
