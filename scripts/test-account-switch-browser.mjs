#!/usr/bin/env node
// Account changes on a shared device with slow, local fixture responses.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-account-switch';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const context = await browser.newContext({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block',
      colorScheme: engine === 'webkit' ? 'dark' : 'light',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date().toISOString();
    const profile = id => ({ id, email: id + '@example.com', display_name: id, settings: { notify_all_messages: false, remote_mode: false } });
    const thread = (id, title) => ({ id, title, agent: 'Codex', meta: {}, created_at: now, updated_at: now, last_activity_at: now, unread_count: 0, pending_questions: 0 });
    const previous = thread('previous', 'Previous account • Travel plans');
    const work = thread('work', 'Release checklist');
    const design = thread('design', 'Design review');
    let user = profile('Ada');
    let releaseInbox, releaseThread;
    const inboxDelay = new Promise(resolve => { releaseInbox = resolve; });
    const threadDelay = new Promise(resolve => { releaseThread = resolve; });
    const counts = { pending_questions: 0, unread_threads: 0, attention: 0 };
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = value => route.fulfill({ json: value });
      if (p === '/auth/status') return json({ authenticated: true, user, signup: 'closed' });
      if (p === '/auth/login') return json({ user });
      if (p === '/events') return new Promise(() => {});
      if (p === '/me') return json({ user, counts });
      if (p === '/threads') {
        const current = user.id === 'Ada' ? work : design;
        await inboxDelay;
        return json({ threads: [current] });
      }
      if (p === '/threads/previous') return route.fulfill({status: 404, json: {error:{code:'not_found'}}});
      if (p === '/threads/past') return json({thread:{...thread('past', 'Release notes'), archived_at: now}});
      if (p === '/threads/work') {
        await threadDelay;
        return json({ thread: work });
      }
      if (p === '/threads/work/messages') return json({ messages: [], has_more: false });
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    await page.addInitScript(({ owner, previous, counts }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('fc.snapshot', JSON.stringify({ user: owner, settings: owner.settings, counts, threads: [previous] }));
      localStorage.setItem('fc.draft.previous', 'Which train should we take?');
      localStorage.setItem('fc.draft.reply.Sam.work', 'Draft for another owner.');
      localStorage.setItem('fc.draft.starter', 'connector');
      localStorage.setItem('fc.draft.connector.agent', 'pi');
      localStorage.setItem('fc.draft.work', 'Check release notes.');
      localStorage.setItem('fc.draft.past', 'Keep this archive for March.');
    }, { owner: profile('Sam'), previous, counts });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base);
    await page.locator('.inbox').waitFor();
    // Wait longer than the snapshot debounce. A slow inbox must neither
    // show the previous account's cache nor resave it under this user.
    await page.waitForTimeout(550);
    assert.equal(await page.locator('.thread-row, .thread-draft').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.snapshot')), null);
    await capture('switch');
    releaseInbox();
    await page.getByText(work.title).waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot'))?.user.id === 'Ada');
    await page.locator('.drafts-link').waitFor();
    await capture('loaded');
    assert.equal(await page.locator('.thread-draft bdi').innerText(), 'Check release notes.');
    assert.deepEqual(await page.evaluate(async () => {
      const { getState } = await import('/src/lib/store.ts');
      return [Object.keys(getState().drafts).sort(), localStorage.getItem('fc.draft.reply.Ada.work'),
        localStorage.getItem('fc.draft.work'), localStorage.getItem('fc.draft.previous'),
        localStorage.getItem('fc.draft.reply.Sam.work')];
    }), [['past', 'work'], 'Check release notes.', null, 'Which train should we take?', 'Draft for another owner.']);

    // Hold a thread response across a sign-out and fresh sign-in.
    const requested = page.waitForRequest('**/api/v1/threads/work');
    await page.evaluate(async () => {
      const { loadThread } = await import('/src/lib/store.ts');
      window.response = loadThread('work');
    });
    await requested;
    await page.evaluate(async () => (await import('/src/lib/store.ts')).signOut());
    await page.locator('#email').waitFor();
    user = profile('Lin');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('local fixture only');
    await page.locator('button[type=submit]').click();
    await page.getByText(design.title).waitFor();
    releaseThread();
    await page.evaluate(() => window.response);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot'))?.user.id === 'Lin');
    assert.deepEqual(await page.locator('.thread-title').allTextContents(), [design.title]);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('fc.snapshot')).threads.map(t => t.id)), ['design']);
    // A second tab signs in. Its snapshot update should make the first
    // tab re-check auth without carrying the existing page state over.
    const other = await page.context().newPage();
    await other.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<title>Same origin</title>' }));
    await other.goto(base);
    user = profile('Ada');
    const rechecked = page.waitForRequest('**/api/v1/auth/status');
    await other.evaluate(({ user, counts, work }) => {
      localStorage.setItem('fc.snapshot', JSON.stringify({ user, counts, settings: user.settings, threads: [work] }));
    }, { user, counts, work });
    await rechecked;
    await page.getByText(work.title).waitFor();
    assert.equal(await page.getByText(design.title).count(), 0);
    await other.close();
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS account switches, cold snapshot ownership and late thread responses');
} finally {
  await browser.close();
  await server.close();
}
