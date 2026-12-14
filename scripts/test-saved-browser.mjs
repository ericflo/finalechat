#!/usr/bin/env node
// Private saved messages, deep links, pagination, retry and live removal.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-saved';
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
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const entries = ['Release checklist', 'Search ranking', 'App icon sketches', 'Welcome page', 'Billing dashboard', 'Tablet layout', 'Design review']
      .map((title, i) => thread(String(i), title, { last_activity_at: ago(24 * (i + 1)), starred: i === 6, unread_count: i === 0 ? 2 : 0,
        preview: ['Ready to deploy.', 'The new weights are in review.', 'I made three versions of the icon.', 'All tests passed.',
          'Receipts now include the reference number.', 'The tablet layout is ready.', 'The new inbox keeps related conversations together.'][i] }));
    const bodies = [
      'All 42 checks passed. The release notes include the updated installation steps.',
      'Exact matches now appear first. Two-letter searches take 30 ms, down from 85 ms.',
      'The rounded corners match the rest of the app. I’ve attached the final two options.',
      'Keep the sample inbox close to the top so people can try it before signing up.',
      '',
      'تم تحديث التصميم للأجهزة اللوحية.',
      'The tablet navigation stays open while the phone layout uses a drawer.',
    ];
    const originals = entries.map((t, i) => ({ id: 'm'+i, thread_id: t.id, sender: i === 3 ? 'user' : 'agent',
      format: 'text', body: bodies[i], created_at: ago(90 + i * 400), meta: {}, saved: i !== 2 }));
    originals[3].origin = 'session';
    const savedRows = () => originals.filter(m => m.saved).map(m => ({
      ...m, title: entries[m.thread_id].title, agent: ['Codex', 'Claude Code', 'Codex', 'eagent'][Number(m.thread_id) % 4],
      saved_at: ago(5 + Number(m.thread_id) * 321), preview: m.body, filenames:
        m.id === 'm2' ? ['app-icon.png', 'tablet.png'] : m.id === 'm4' ? ['report-' + 'a'.repeat(120) + '.csv'] : [],
    }));
    let fail = false, failPage = false, slowPage = false;
    const routeApp = async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 1 }, features: [] });
      if (p === '/threads') return json({ threads: entries });
      if (p === '/saved-messages') {
        const cursor = url.searchParams.get('cursor');
        const threadId = url.searchParams.get('thread_id');
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const from = url.searchParams.get('from');
        // A bookmarked conversation is sorted by save date, even when
        // the messages were originally written in a different order.
        const source = savedRows();
        if (threadId === '2') {
          const sample = source.find(m => m.id === 'm2');
          sample.created_at = '2024-02-01T10:00:00';
          sample.saved_at = '2025-04-05T11:00:00';
          source.push({ ...sample, id: 'second', filenames: [], sender: 'user', origin: 'session',
            preview: 'Use the rounded version for the phone.', created_at: '2025-04-01T09:00:00', saved_at: '2025-04-05T10:00:00' },
          { ...sample, id: 'third', filenames: [], preview: 'The export is ready.', saved_at: '2025-04-04T11:00:00' });
        }
        const rows = source.filter(m => (!threadId || threadId === m.thread_id) &&
          (!from || (from === 'agent' ? m.sender === 'agent' : m.origin === (from === 'me' ? 'session' : 'token'))) &&
          (!url.searchParams.has('with_files') || (url.searchParams.get('with_files') === '1' && m.filenames.length > 0)) &&
          [m.title, m.agent, m.preview, ...m.filenames].join(' ').toLowerCase().includes(q));
        if (cursor && failPage) return json({ error: { message: 'Offline.' } }, 503);
        if (cursor && slowPage) await new Promise(resolve => setTimeout(resolve, 1200));
        const start = Number(cursor || 0);
        return json({ messages: rows.slice(start, start+5), next_cursor: start+5 < rows.length ? String(start+5) : undefined });
      }
      const selected = entries.find(t => p === '/threads/' + t.id);
      if (selected) return json({ thread: selected });
      const msg = originals.find(m => p === '/messages/' + m.id || p === '/messages/' + m.id + '/saved');
      if (msg && req.method() === 'PUT') {
        if (fail) return json({ error: { message: 'Offline.' } }, 503);
        msg.saved = req.postDataJSON().saved;
        return json({ message_id: msg.id, thread_id: msg.thread_id, saved: msg.saved });
      }
      if (msg) return json({ message: msg });
      if (p.endsWith('/messages')) return json({ messages: originals.filter(m => p === '/threads/'+m.thread_id+'/messages'), has_more: false });
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    };
    await page.route('**/*', routeApp);
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const inboxLink = page.getByRole('link', { name: 'Saved messages' });
    const field = page.getByRole('searchbox', { name: 'Search saved messages' });
    const rows = page.locator('.saved-entry');
    const saved = page.getByRole('button', { name: 'Remove from saved messages' });
    await page.goto(base + '/');
    await inboxLink.waitFor();
    await page.getByText('App icon sketches').waitFor();
    await capture('inbox');
    await page.locator('.thread-row').filter({ hasText: 'App icon sketches' }).click();
    const actions = page.getByRole('group', { name: 'Message actions' });
    const save = button('Save message');
    await actions.waitFor();
    if (name === 'desktop') {
      await button('Shortcuts and gestures').click();
      const dialog = page.getByRole('dialog', { name: 'Shortcuts and gestures' });
      await dialog.waitFor();
      await capture('shortcuts');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    }
    await page.mouse.move(width - 2, 2);
    const more = actions.getByRole('button', { name: 'More message actions' });
    const hover = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))').matches);
    const position = await (hover ? save : more).boundingBox();
    const bubble = page.locator('#message-m2 .bubble');
    const bounds = await bubble.boundingBox();
    const messageTime = page.locator('#message-m2 .msg-meta time');
    if (hover) {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.message-link')).opacity === '0');
      const stamp = await messageTime.boundingBox();
      assert.ok(stamp.x >= bounds.x + bounds.width && stamp.y + stamp.height <= bounds.y + bounds.height,
        'the hidden toolbar pushed the timestamp onto its own row');
      await bubble.hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.message-link')).opacity === '1');
      assert.deepEqual(await bubble.boundingBox(), bounds);
      await page.mouse.move(width - 2, 2);
      await save.focus();
      await page.keyboard.press('Tab');
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.message-link')).opacity === '1');
      assert.ok(await actions.evaluate(el => el.contains(document.activeElement)), 'keyboard focus left the action group');
      assert.deepEqual(await bubble.boundingBox(), bounds);
      await capture('keyboard-actions');
    } else {
      assert.ok(await more.evaluate(el => el.offsetHeight >= 44 && el.offsetWidth >= 44 && !!el.querySelector('time')));
      await more.click();
      await save.waitFor();
      assert.equal(await save.getAttribute('aria-pressed'), 'false');
      await capture('touch-actions');
    }
    fail = true;
    await save.click();
    await page.getByText('Couldn’t save this message.').waitFor();
    if (hover) assert.equal(await save.getAttribute('aria-pressed'), 'false');
    else assert.equal(await more.locator('.saved-mark').count(), 0);
    fail = false;
    await button('Retry').click();
    if (hover) await saved.waitFor();
    else await more.locator('.saved-mark').waitFor();
    assert.ok(Math.abs((await (hover ? saved : more).boundingBox()).x - position.x) < 1, 'the bookmark moved when saved');
    await page.mouse.move(width - 2, 2);
    if (hover) {
      await page.waitForFunction(() =>
        getComputedStyle(document.querySelector('.bookmark[aria-pressed=true]')).opacity === '1');
      assert.deepEqual(await bubble.boundingBox(), bounds);
      assert.ok((await messageTime.boundingBox()).x >= position.x + position.width, 'bookmark covers timestamp');
    }
    await capture('bookmarked');
    await button('View').click();
    assert.match(await rows.filter({ hasText: 'Welcome page' }).locator('.saved-from').textContent(), /^You/);
    await rows.nth(4).waitFor();
    await capture('saved');
    const files = button('With files');
    const selectSender = label => page.locator('.message-senders label').getByText(label, { exact: true }).click();
    const suffix = rows.filter({ hasText: 'Billing dashboard' }).locator('.saved-files bdi > span').last();
    assert.ok(await suffix.evaluate(el => el.textContent.endsWith('.csv') && el.clientWidth >= el.scrollWidth));
    await files.click();
    await rows.locator('.saved-files.full').nth(2).waitFor();
    assert.equal(await rows.count(), 2);
    assert.ok(await rows.locator('.saved-files.full bdi').evaluateAll(tags => tags.every(el => el.scrollWidth <= el.clientWidth + 1)));
    await capture('files');
    await selectSender('You');
    await page.getByText('No matching messages').waitFor();
    await files.click();
    await rows.filter({ hasText: 'Welcome page' }).waitFor();
    assert.equal(await rows.count(), 1);
    await selectSender('Terminal');
    await button('Clear filters').click();
    await rows.nth(4).waitFor();
    failPage = true;
    await button('Load more').click();
    await button('Retry').click();
    assert.equal(await rows.count(), 5);
    failPage = false;
    await button('Retry').click();
    await rows.nth(6).waitFor();
    assert.equal(await rows.count(), 7);
    const last = rows.nth(6);
    await field.press('ArrowDown');
    await page.keyboard.press('End');
    assert.ok(await last.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Home');
    assert.ok(await rows.first().evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom));
    await page.keyboard.press('End');
    await capture('keyboard-list');
    const offset = (await last.boundingBox()).y;
    await page.keyboard.press('Enter');
    await page.locator('#message-m6').waitFor();
    assert.match(await button('Back').getAttribute('title'), /Saved messages/);
    slowPage = name === 'phone';
    await button('Back').click();
    await last.waitFor();
    slowPage = false;
    await page.waitForFunction(() => document.activeElement === document.querySelectorAll('.saved-entry')[6]);
    await page.waitForFunction(y => Math.abs(document.querySelectorAll('.saved-entry')[6].getBoundingClientRect().y - y) < 3, offset);
    await capture('restored');
    // A save in a different tab must not flash an empty list or drop the last page.
    await page.evaluate(() => window.stream.dispatchEvent(new MessageEvent('message.saved', {
      data: JSON.stringify({ thread_id: '0', message_id: 'm0', saved: true }),
    })));
    await page.locator('main[aria-busy="true"]').waitFor();
    assert.equal(await rows.count(), 7);
    await page.locator('main[aria-busy="false"]').waitFor();
    assert.equal(await rows.count(), 7);
    await page.keyboard.press('?');
    const guide = page.getByRole('dialog', { name: 'Shortcuts and gestures' });
    await guide.waitFor();
    await page.keyboard.press('Control+k');
    assert.ok(await guide.evaluate(el => el.contains(document.activeElement)), 'search cannot take focus from a dialog');
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'detached' });
    await page.keyboard.press('Control+k');
    assert.ok(await field.evaluate(el => document.activeElement === el));
    await field.fill('tablet.png');
    await rows.locator('mark').waitFor();
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.locator('.saved-files bdi').textContent(), 'tablet.png');
    await files.click();
    await rows.locator('.saved-files.full').nth(1).waitFor();
    await selectSender('Agents');
    await rows.locator('.saved-files.full').nth(1).waitFor();
    await capture('filtered');
    await rows.first().click();
    await page.locator('#message-m2').waitFor();
    await button('Back').click();
    await rows.locator('mark').waitFor();
    assert.equal(await field.inputValue(), 'tablet.png');
    assert.ok(await page.getByRole('radio', { name: 'Agents' }).isChecked());
    assert.equal(await files.getAttribute('aria-pressed'), 'true');
    assert.ok(!page.url().includes('tablet.png'));
    await selectSender('All');
    await files.click();
    await field.fill('.csv');
    await rows.locator('mark').filter({ hasText: '.csv' }).waitFor();
    const marked = rows.locator('.saved-files mark');
    assert.ok(await marked.evaluate(el => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 1),
      'search match clipped in a long filename');
    await field.fill('tablet.png');
    await rows.locator('mark').filter({ hasText: 'tablet.png' }).waitFor();
    await saved.click();
    await page.getByText('No matching messages').waitFor();
    await button('Undo').click();
    await rows.locator('mark').waitFor();
    assert.equal(await button('View').count(), 0, 'Undo inside Saved should not offer to reopen the same list');
    await field.press('Escape');
    await rows.nth(4).waitFor();
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      await capture('narrow');
      assert.ok(await page.locator('.saved-page').evaluate(el => el.scrollWidth <= el.clientWidth+1));
      await page.setViewportSize({ width, height });
    }
    const event = (name, detail) => page.evaluate(([type, data]) =>
      window.stream.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })), [name, detail]);
    await event('message.saved', { thread_id: '0', message_id: 'm0', saved: false });
    await rows.filter({ hasText: 'Release checklist' }).waitFor({ state: 'detached' });
    await event('message.deleted', { thread: entries[3], message_id: 'm3' });
    await rows.filter({ hasText: 'Welcome page' }).waitFor({ state: 'detached' });
    await event('thread.deleted', { thread_id: '1' });
    await rows.filter({ hasText: 'Search ranking' }).waitFor({ state: 'detached' });
    await rows.filter({ hasText: 'App icon sketches' }).click();
    await button('Thread options').click();
    await button('Saved messages').click();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await page.locator('.result-day').count(), 2);
    assert.equal(await rows.locator('.saved-heading').count(), 0);
    assert.equal(await rows.nth(1).locator('.result-byline bdi').textContent(), 'You');
    const time = rows.first().locator('time');
    assert.equal(await time.getAttribute('datetime'), '2025-04-05T11:00:00');
    assert.match(await time.getAttribute('aria-label'), /^Saved .*2025.*Sent .*2024/);
    await capture('thread');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      const list = page.locator('.thread-results');
      await list.evaluate(el => el.style.setProperty('--chat-size', '21px'));
      assert.ok(await rows.first().evaluate(el => {
        const body = el.querySelector('.saved-preview');
        const byline = el.querySelector('.result-byline');
        return body.getBoundingClientRect().top >= byline.getBoundingClientRect().bottom &&
          body.scrollHeight <= body.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
      }));
      await capture('thread-large');
      await list.evaluate(el => el.style.removeProperty('--chat-size'));
      await page.setViewportSize({ width, height });
    }
    await event('message.saved', { thread_id: '2', message_id: 'm2', saved: false });
    await rows.filter({ hasText: 'rounded corners' }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('.result-day').count(), 2, 'day label follows the first surviving save');
    await selectSender('You');
    await page.waitForFunction(() => document.querySelectorAll('.saved-entry').length === 1);
    assert.equal(await page.locator('.result-day').count(), 1);
    await page.getByRole('link', { name: 'Show all' }).click();
    await rows.nth(4).waitFor();
    // Step past the visible rows while the sheet holds the page still.
    if (name === 'phone') await page.setViewportSize({ width, height: 520 });
    await button('Load more').click();
    await rows.nth(6).waitFor();
    await rows.first().press('Space');
    const reader = page.getByRole('region', { name: 'Message reader' });
    for (let i = 0; i < 6; i++) await button('Next result').click();
    await reader.getByText(bodies[6]).waitFor();
    await reader.getByRole('link', { name: 'Show in thread' }).click();
    await page.locator('#message-m6').waitFor();
    assert.match(await button('Back').getAttribute('title'), /Saved messages/);
    await button('Back').click();
    await page.waitForFunction(() => {
      const active = document.querySelectorAll('.saved-entry')[6];
      return active && active === document.activeElement && active.getBoundingClientRect().bottom <= innerHeight &&
        active.getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom;
    });
    await capture('reader-return');
    assert.equal(await reader.count(), 0);
    assert.equal(await page.evaluate(() => document.body.style.position), '');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS saved messages, undo, deep links, search and live updates');
} finally {
  await browser.close();
  await server.close();
}
