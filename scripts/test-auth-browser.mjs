#!/usr/bin/env node
// Exercise sign-in and registration against a local auth fixture.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-auth';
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
    const thread = { id: 'work', title: 'Release', agent: 'Codex', meta: {}, created_at: now, updated_at: now, last_activity_at: now, unread_count: 0, pending_questions: 0 };
    const message = { id: 'first', thread_id: 'work', sender: 'agent', body: 'All tests passed.', format: 'text', meta: {}, created_at: now };
    let signup = 'open';
    let fail = false;
    const submissions = [];
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/auth/status') return json({ authenticated: false, signup });
      if (p === '/auth/login' || p === '/auth/register') {
        submissions.push({ endpoint: p, ...req.postDataJSON() });
        if (fail) return json({ error: { code: 'invalid_credentials', message: 'Email or password is incorrect.' } }, 401);
        return json({ user });
      }
      if (p === '/events') return new Promise(() => {});
      if (p === '/me') return json({ user, counts: { pending_questions: 0, unread_threads: 0 } });
      if (p === '/threads') return json({ threads: [thread] });
      if (p === '/threads/work') return json({ thread });
      if (p === '/threads/work/messages') return json({ messages: [message], has_more: false });
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const email = page.locator('#email');
    const password = page.locator('#password');
    const submit = page.locator('button[type="submit"]');
    const destination = '/t/work?m=first';
    await page.goto(base + destination);
    await email.waitFor();
    assert.equal(await email.evaluate(el => document.activeElement === el), await page.evaluate(() => matchMedia('(pointer: fine)').matches));
    await capture('login');
    await email.fill(user.email);
    await password.fill('local fixture only');
    await page.getByRole('button', { name: 'Show password' }).click();
    assert.equal(await password.getAttribute('type'), 'text');
    assert.equal(submissions.length, 0);
    fail = true;
    await submit.click();
    await page.getByRole('alert').filter({ hasText: 'Email or password is incorrect.' }).waitFor();
    assert.equal(await password.getAttribute('type'), 'password');
    assert.equal(await email.inputValue(), user.email);
    if (name === 'phone') await capture('retry');
    await password.fill('corrected fixture');
    assert.equal(await page.locator('.form-error').count(), 0);
    fail = false;
    // The event stream connects after loading the inbox. The old submit
    // handler bounced back to / as soon as that load completed.
    const connected = page.waitForRequest(req => new URL(req.url()).pathname === '/api/v1/events');
    await password.press('Enter');
    await connected;
    await page.locator('#message-first').waitFor();
    assert.equal(page.url(), base + destination);
    assert.deepEqual(submissions.at(-1), { endpoint: '/auth/login', email: user.email, password: 'corrected fixture' });

    signup = 'invite';
    await page.goto(base + destination);
    await email.fill(user.email);
    await password.fill('old password');
    const create = page.getByRole('link', { name: 'Create an account' });
    await create.click();
    await page.locator('#invite').waitFor();
    assert.equal(await email.inputValue(), user.email);
    assert.equal(await password.inputValue(), '');
    const login = page.getByRole('link', { name: 'Sign in', exact: true });
    await login.click();
    await create.click();
    await page.locator('#invite').waitFor();
    await page.reload();
    await email.fill(user.email);
    await password.pressSequentially('veryshort');
    await page.locator('#invite').fill('sample');
    await submit.click();
    assert.equal(submissions.length, 2);
    await password.fill('longer fixture');
    await page.locator('#password-help .met').waitFor();
    await page.evaluate(() => document.activeViewTransition?.finished);
    await capture('invite');
    await submit.click();
    await page.locator('#message-first').waitFor();
    assert.equal(page.url(), base + destination);
    assert.deepEqual(submissions.at(-1), { endpoint: '/auth/register', email: user.email, password: 'longer fixture', display_name: '', invite_code: 'sample' });

    signup = 'first';
    await page.goto(base + '/register');
    await page.getByText(/first account/).waitFor();
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 540 });
      assert.equal(await page.evaluate(() => document.body.scrollWidth), 320);
      await submit.scrollIntoViewIfNeeded();
      await capture('small');
      await page.setViewportSize({ width, height });
    }
    signup = 'closed';
    await page.reload();
    await page.getByRole('heading', { name: 'Registration is closed' }).waitFor();
    assert.equal(await email.count(), 0);
    await login.click();
    await email.waitFor();
    assert.equal(await create.count(), 0);
    signup = 'open';
    await page.goto(base + '/register');
    await email.waitFor();
    await capture('register');
    await page.goto(base + '/login?next=' + encodeURIComponent('//elsewhere.example/t/work'));
    await email.fill(user.email);
    await password.fill('local fixture only');
    await submit.click();
    await page.locator('.inbox').waitFor();
    assert.equal(page.url(), base + '/');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS sign-in, retry, deep links, signup modes and password controls');
} finally {
  await browser.close();
  await server.close();
}
