#!/usr/bin/env node
// Exercise setup with an in-memory token API and a fake clipboard.
// Uses the same separate Playwright installation as test-home-browser.mjs.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-agents';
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
    const user = { id: 'u1', email: 'ada@example.com', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
    const now = new Date().toISOString();
    const tokens = [];
    let fail = false;
    const fixture = 'test-value-never-shown-in-screenshots';
    let count = 0;
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/auth/status') return json({ authenticated: true, user, signup: 'open' });
      if (p === '/events') return new Promise(() => {});
      if (p === '/me') return json({ user, counts: { pending_questions: 0, unread_threads: 0 } });
      if (p === '/tokens' && req.method() === 'POST') {
        const token = { id: 'test-' + (++count), prefix: 'sample', name: req.postDataJSON().name, created_at: now, last_used_at: null };
        tokens.unshift(token);
        return json({ token, secret: fixture });
      }
      if (p === '/tokens') return fail ? json({ error: { message: 'List is unavailable' } }, 503) : json({ tokens });
      if (p.startsWith('/tokens/') && req.method() === 'DELETE') {
        const index = tokens.findIndex(t => t.id === p.split('/').pop());
        assert.notEqual(index, -1);
        tokens.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
      return json({ threads: [], questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      assert.ok(!(await page.locator('body').innerText()).includes(fixture));
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/settings/agents');
    await page.locator('#token-name').waitFor();
    await capture('empty');
    const button = name => page.getByRole('button', { name, exact: true });
    const input = page.locator('#token-name');
    const issue = async () => {
      await input.fill('  Work laptop  ');
      await button('Create token').click();
      await button('Copy token').waitFor();
      assert.equal(tokens[0].name, 'Work laptop');
      assert.ok(!(await page.content()).includes(fixture));
    };
    await issue();
    await button('Copy token').click();
    assert.equal(await page.evaluate(() => window.copied), fixture);
    await button('Show token').click();
    assert.equal(await page.locator('.token-value code').innerText(), fixture);
    await button('Hide token').click();
    assert.ok(!(await page.content()).includes(fixture));
    assert.ok(await page.evaluate(value => !JSON.stringify(localStorage).includes(value) && !JSON.stringify(sessionStorage).includes(value), fixture));

    await page.getByRole('radio', { name: 'Codex' }).click();
    await button('Copy command for Connect Codex').click();
    assert.equal(await page.evaluate(() => window.copied), 'finalechat install codex');
    assert.equal(await button('Copy token').count(), 1, 'new copy clears previous feedback');
    await page.evaluate(() => scrollTo(0, 0));
    await capture('token');
    await button('Copy command for Sign in').click();
    assert.equal(await page.evaluate(() => window.copied), 'finalechat --url ' + base + ' login');
    await page.locator('.agent-manual summary').click();
    await button('Copy command for Set up your shell (Bash or Zsh)').click();
    const shell = await page.evaluate(() => window.copied);
    assert.ok(shell.includes('read -rs FINALECHAT_TOKEN') && shell.includes('FINALECHAT_URL=' + base) && !shell.includes(fixture));
    assert.ok(!(await page.locator('main').innerText()).includes(fixture));
    for (const w of [320, 390, 768, 780, 810, width]) {
      await page.setViewportSize({ width: w, height });
      const overflow = await page.locator('.agent-setup .card, .setup-command pre, .setup-choice, .setup-choice label, .token-actions').evaluateAll(
        all => all.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
      assert.deepEqual(overflow, [], 'no horizontal overflow at ' + w + ': ' + overflow);
    }
    await page.locator('.agent-manual summary').click();
    await button('I’ve saved it').click();
    await button('New token').waitFor();
    assert.equal(await button('Show token').count(), 0);
    await button('Revoke Work laptop').click();
    await button('Cancel').click();
    assert.equal(tokens.length, 1);
    await button('Revoke Work laptop').click();
    await button('Revoke token').click();
    await input.waitFor();
    assert.equal(tokens.length, 0);
    await issue();
    await button('Revoke Work laptop').click();
    await button('Revoke token').click();
    await input.waitFor();
    assert.equal(await button('Show token').count(), 0);

    fail = true;
    await page.reload();
    await button('Try again').waitFor();
    fail = false;
    const names = ['Office', 'Build server', 'MacBook', 'Home', 'A'.repeat(120)];
    tokens.push(...names.map((name, i) => ({ name, id: 'existing-' + i, prefix: 'sample', created_at: now, last_used_at: i % 2 ? now : null })));
    await button('Try again').click();
    await button('Show all 5 tokens').waitFor();
    assert.equal(await page.locator('.token-row').count(), 3);
    await capture('connected');
    await button('Show all 5 tokens').click();
    assert.equal(await page.locator('.token-row').count(), 5);
    assert.ok(await page.locator('.token-row').last().evaluate(el => el.scrollWidth <= el.clientWidth));
    await button('New token').click();
    await input.fill('Something else');
    await button('Cancel').click();
    assert.equal(tokens.length, 5);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS agent setup, token privacy, create, revoke, clipboard, retry and layouts');
} finally {
  await browser.close();
  await server.close();
}
