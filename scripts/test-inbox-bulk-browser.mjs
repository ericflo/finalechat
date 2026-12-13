#!/usr/bin/env node
// Large selections should remain usable across the API limit of 100.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-inbox-bulk';
await mkdir(shots, { recursive: true });
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const thread = (id, title, over = {}) => ({
  id, external_id: `demo:${id}`, title, agent: 'eagent', meta: {}, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(1), last_read_at: ago(0),
  archived_at: null, muted: false, preview: '', preview_sender: 'agent', unread_count: 0, pending_questions: 0, description: '', summary: '', title_pinned: false, description_pinned: false, activity: null, ...over,
});
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['narrow', 320, 640], ['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const entries = Array.from({ length: 205 }, (_, i) => thread(String(i),
      ['Release notes', 'Billing dashboard', 'Tablet layout', 'Inbox redesign', 'Keyboard shortcuts', 'Design review'][i] || 'Session ' + (i + 1),
      { last_activity_at: ago(i * 4), preview: ['The notes are ready to share.', 'I added the new filters.', 'The last two checks passed.',
        'Reordered the thread list.', 'I added a shortcut for search.', 'I checked the new colors.'][i] || 'All checks passed.', unread_count: i % 3 }));
    const writes = [];
    let failAt;
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: {}, features: [] });
      if (p === '/counts') return json({ counts: {} });
      if (p === '/threads') {
        const offset = Number(url.searchParams.get('cursor') || 0);
        return json({ threads: entries.slice(offset, offset + 100), next_cursor: offset + 100 < entries.length ? String(offset + 100) : undefined });
      }
      if (p === '/threads/bulk') {
        const { ids, ...patch } = req.postDataJSON();
        writes.push({ ids, patch });
        if (ids.length > 100) return json({ error: { message: 'ids must contain between 1 and 100 thread ids.' } }, 422);
        if (writes.length === failAt) {
          await new Promise(resolve => setTimeout(resolve, 950));
          return json({ error: { message: 'Service temporarily unavailable.' } }, 503);
        }
        const touched = entries.filter(t => ids.includes(t.id));
        for (const t of touched) {
          if ('muted' in patch) t.muted = patch.muted;
          if ('archived' in patch) t.archived_at = patch.archived ? ago(0) : null;
          if (patch.mark_read) t.unread_count = 0;
        }
        return json(patch.delete ? { deleted: ids, threads: [] } : { threads: touched, deleted: [] });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto(base + '/');
    for (const count of [200, 205]) {
      await button('Load older threads').click();
      await page.waitForFunction(n => document.querySelectorAll('.thread-row').length === n, count);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await button('Select threads').click();
    await page.getByRole('checkbox', { name: 'Select all visible threads' }).check();
    await capture('selected');
    const bar = page.getByRole('toolbar', { name: 'Bulk actions' });
    const count = n => bar.getByText(n + ' selected', { exact: true }).waitFor();
    assert.equal(await button('Select all visible').count(), 0);
    assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth));
    failAt = 2;
    await button('Mute').click();
    await bar.getByText('Muting 100 of 205').waitFor();
    assert.ok(await button('Delete').isDisabled());
    await capture('progress');
    const failure = page.getByText(/100 of 205 muted/);
    await failure.waitFor();
    await count(105);
    assert.equal(await page.locator('.thread-row.selected .muted-icon').count(), 0);
    const gap = await page.evaluate(() => document.querySelector('.bulk-bar').getBoundingClientRect().top -
      document.querySelector('.toast').getBoundingClientRect().bottom);
    assert.ok(gap > 0, 'feedback should leave actions tappable');
    await capture('failure');
    await button('Mute').click();
    await button('Unmute').waitFor();
    assert.deepEqual(writes.map(w => w.ids.length), [100, 100, 100, 5]);
    assert.deepEqual(writes[2].ids, writes[1].ids);
    assert.ok(entries.every(t => t.muted));
    await button('Select all visible').click();
    await count(205);
    await button('Mark read').click();
    await page.getByText('205 threads marked read').waitFor();
    assert.equal(await page.locator('.unread-count').count(), 0);
    failAt = writes.length + 2;
    await button('Archive').click();
    await page.getByText(/100 of 205 archived/).waitFor();
    await count(105);
    assert.equal(await page.locator('.thread-row').count(), 105);
    await button('Undo').click();
    await page.waitForFunction(() => document.querySelectorAll('.thread-row').length === 205);
    assert.equal(writes.at(-1).ids.length, 100);
    assert.deepEqual(writes.at(-1).patch, { archived: false });
    await button('Select all visible').click();
    await button('Archive').click();
    await page.getByText('205 threads archived', { exact: true }).waitFor();
    await button('Undo').click();
    await page.waitForFunction(() => document.querySelectorAll('.thread-row').length === 205);
    assert.deepEqual(writes.slice(-3).map(w => w.ids.length), [100, 100, 5]);
    assert.ok(entries.every(t => !t.archived_at));
    await button('Select all visible').click();
    await button('Delete').click();
    await button('Cancel').click();
    assert.ok(writes.every(w => !w.patch.delete));
    failAt = writes.length + 2;
    await button('Delete').click();
    await button('Delete threads').click();
    await page.getByText(/100 of 205 deleted/).waitFor();
    await count(105);
    assert.equal(await page.locator('.thread-row').count(), 105);
    await button('Delete').click();
    await page.getByText('Delete 105 threads?').waitFor();
    await button('Delete threads').click();
    await bar.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.thread-row').count(), 0);
    assert.ok(writes.every(w => w.ids.length > 0 && w.ids.length <= 100));
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS 205-thread selection, partial failure, undo, retry and deletion confirmation');
} finally {
  await browser.close();
  await server.close();
}
