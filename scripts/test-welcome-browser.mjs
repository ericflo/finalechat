#!/usr/bin/env node
// Exercise the first visit with simulated push permissions and a local account.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-welcome';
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

    let tokenRequests = 0;
    let host = false;
    const connector = { id: 'local', name: 'Laptop', provider: 'eagent', state: 'active', online: true };
    const resource = { id: 'project', label: 'Trail', connector_id: connector.id, descriptor: { actions: [{ operation: 'session.start' }] } };
    let connected = false;
    let fail = false;
    let token = false;
    const thread = { id: 'story', title: 'Trail journal', agent: 'Claude Code', meta: {}, created_at: now, updated_at: now, last_activity_at: now,
      preview: 'Both icon options are ready.', preview_sender: 'agent', unread_count: 1, pending_questions: 0, archived_at: null, muted: false };
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
      Object.defineProperty(window, 'PushManager', {value: class {}});
      Object.defineProperty(window, 'Notification', {value: {permission: 'default', requestPermission: async () => {
        window.prompts = 1 + (window.prompts || 0);
        return 'denied';
      }}});
    });
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') return route.continue();
      assert.equal(req.method(), 'GET');
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/auth/status') return json({ authenticated: true, user, signup: 'open', push_enabled: true });
      if (host && p === '/connectors') return json({ connectors: [connector] });
      if (host && p === '/connectors/local') return json({ connector, online: true, resources: [resource] });
      if (host && p === '/settings-resources/project') return json({ resource, connector, online: true });
      if (p === '/events') return new Promise(() => {});
      if (p === '/me') return json({ user, push_enabled: true, counts: { pending_questions: 0, unread_threads: connected ? 1 : 0 } });
      if (p === '/tokens') tokenRequests++;
      if (p === '/tokens') return fail ? json({ error: { message: 'List is unavailable' } }, 503) : json({ tokens: token ? [{ id: 'demo', name: 'Laptop', prefix: 'sample', created_at: now }] : [] });
      return json({ threads: connected ? [thread] : [], questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const link = name => page.getByRole('link', { name, exact: true });
    const tip = page.locator('.inbox-tip');
    const checkWidth = async () => {
      for (const w of [320, 360, 590, 610, 640, width]) {
        await page.setViewportSize({ width: w, height });
        assert.deepEqual(await page.locator('.inbox-welcome, .welcome-actions, .welcome-body, .inbox-tip, .welcome-command').evaluateAll(
          els => els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className)), [], 'no overflow at ' + w);
      }
    };
    await page.goto(base);
    await link('Connect an agent').waitFor();
    await tip.waitFor();
    await capture('new');
    await checkWidth();
    assert.equal(await page.evaluate(() => window.prompts), undefined, 'permission waits for an explicit click');

    await link('Connect an agent').click();
    await page.locator('#token-name').waitFor();
    token = true;
    await button('Back').click();
    await button('Copy test command').waitFor();
    await checkWidth();
    await capture('token');
    await button('Copy test command').click();
    assert.equal(await page.evaluate(() => window.copied), 'finalechat say -t ext:quickstart "Hello, inbox"');

    fail = true;
    await page.reload();
    await button('Check again').waitFor();
    assert.equal(await link('Connect an agent').count(), 0);
    fail = false;
    await button('Check again').click();
    await button('Copy test command').waitFor();
    connected = true;
    const before = tokenRequests;
    await page.reload();
    await page.getByText(thread.title, { exact: true }).first().waitFor();
    await tip.waitFor();
    await capture('connected');
    assert.equal(tokenRequests, before, 'an active account does not need token checks');
    assert.equal(await page.locator('.inbox-welcome').count(), 0);
    await button('Enable').click();
    await tip.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.prompts), 1);
    await page.reload();
    await button('Hide notification tip').click();
    connected = false;
    token = false;
    await page.reload();
    await link('Try the sample inbox').waitFor();
    assert.equal(await tip.count(), 0);
    await link('Try the sample inbox').click();
    await page.locator('#sample').waitFor();
    await page.waitForFunction(() => Math.abs(document.querySelector('#sample').getBoundingClientRect().top) < 140);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sample');
    host = true;
    await page.goto(base);
    await link('New session').waitFor();
    assert.equal(await link('New session').getAttribute('href'), '/new/project');
    if (name === 'phone') {
      await page.addInitScript(() => {
        localStorage.removeItem('fc.setup.dismissed');
        Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' });
      });
      await page.reload();
      await tip.getByText(/Add to Home Screen/).waitFor();
      assert.equal(await button('Enable').count(), 0, 'iOS browser should explain installation first');
      await link('New session').waitFor();
      await capture('install');
      await tip.getByRole('button', { name: 'How to install' }).click();
      await page.getByRole('dialog', { name: 'Install Finalechat' }).waitFor();
      await capture('instructions');
      await button('Got it').click();
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS inbox setup and first message');
} finally {
  await browser.close();
  await server.close();
}
