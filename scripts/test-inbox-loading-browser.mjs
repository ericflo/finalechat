#!/usr/bin/env node
// Startup, failure recovery and cached inbox refresh on slow connections.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inbox-loading';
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
      colorScheme: name === 'tablet' ? 'dark' : 'light',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date().toISOString();
    const user = { id: 'az', email: 'az@example.com', display_name: 'Ari', settings: { notify_all_messages: false, remote_mode: false } };
    const work = { id: 'work', title: 'Weekend in Portland', description: 'The train schedule and reservation details are ready.', agent: 'Codex', meta: {},
      created_at: now, last_activity_at: now, updated_at: now, unread_count: 0, pending_questions: 0 };
    let release;
    let delay = new Promise(resolve => { release = resolve; });
    let fail = true;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/auth/status') return json({ authenticated: true, user, signup: 'closed' });
      if (p === '/events') return new Promise(() => {});
      if (p === '/me') return json({ user, counts: { pending_questions: 0, unread_threads: 0 } });
      if (p === '/threads') {
        const archived = url.searchParams.has('archived');
        if (url.searchParams.get('q')) return json({ threads: archived ? [] : [work] });
        if (archived) return json({ threads: [{ ...work, title: 'Past trip', id: 'past', archived_at: now }] });
        await delay;
        if (fail) return json({ error: { message: 'The service is temporarily unavailable.', code: 'busy' } }, 503);
        return json({ threads: [work] });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base);
    await page.locator('.inbox .skeleton').first().waitFor();
    await capture('loading');
    release();
    const retry = page.getByRole('button', { name: 'Try again', exact: true });
    await retry.waitFor();
    assert.equal(await page.locator('.skeleton').count(), 0);
    await capture('failed');
    const thread = page.locator('.thread-row[href="/t/work"]');
    // Search and archive each have their own request. A failed inbox
    // must not keep those successful results behind placeholders.
    await page.getByRole('button', { name: 'Archived' }).click();
    await page.getByText('Past trip').waitFor();
    await page.getByRole('button', { name: 'All', exact: true }).click();
    const search = page.getByPlaceholder('Search threads');
    await search.fill('Portland');
    await thread.waitFor();
    await search.fill('');
    await retry.waitFor();
    fail = false;
    delay = new Promise(resolve => { release = resolve; });
    await retry.click();
    const busy = page.getByRole('button', { name: 'Retrying…' });
    await busy.waitFor();
    assert.ok(await busy.isDisabled());
    release();
    await thread.waitFor();
    assert.equal(await retry.count(), 0);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fc.snapshot'))?.threads[0]?.id === 'work');

    // A refresh failure keeps the cached list and provides a direct retry.
    fail = true;
    await page.reload();
    const refresh = page.getByRole('button', { name: 'Showing saved inbox Retry' });
    await refresh.waitFor();
    assert.equal(await retry.count(), 0);
    await thread.waitFor();
    await capture('refresh');
    work.title = 'Weekend itinerary';
    fail = false;
    await refresh.click();
    await page.getByText(work.title).waitFor();
    assert.equal(await refresh.count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS inbox placeholders, independent searches, archive, cold and cached retries');
} finally {
  await browser.close();
  await server.close();
}
