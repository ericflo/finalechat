#!/usr/bin/env node
// Multiple questions from different threads with a short deadline below the fold.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-pending';
await mkdir(shots, { recursive: true });

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const thread = (id, title, over = {}) => ({
  id, external_id: `demo:${id}`, title, agent: 'eagent', meta: {}, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(1), last_read_at: ago(0),
  archived_at: null, muted: false, preview: '', preview_sender: 'agent', unread_count: 0, pending_questions: 0, description: '', summary: '', title_pinned: false, description_pinned: false, activity: null, ...over,
});

const subjects = [
  ['Trail journal', 'Which cover should we use for the summer issue?', 'Sunrise', 'Lake'],
  ['Docs site', 'Include preview links in the release notes?', 'Include links', 'Skip'],
  ['iOS app', 'Keep the tab bar at the bottom on tablets?', 'Keep it', 'Move it'],
  ['Receipt export', 'Which format should I use for the sample invoices?', 'PDF', 'HTML'],
  ['Cloud migration', 'The maintenance window is closing. Finish the database migration now?', 'Finish now', 'Pause'],
  ['Illustrations', 'Which illustration should I use for the empty screen?', 'Kite', 'Plane'],
];
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1280, 900]]) {

    const questions = subjects.map(([, prompt, a, b], i) => ({
      id: 'q' + i, thread_id: 't' + i, prompt, options: [{ label: a }, { label: b }],
      allow_freeform: true, multi_select: false, status: 'pending', answer: null, meta: {},
      created_at: ago(i + 2), answered_at: null, expires_at: i === 4 ? ago(-1.5) : i === 0 ? ago(-60) : null,
    }));
    const threads = subjects.map(([title, prompt], i) => thread('t' + i, title, {
      pending_questions: 1, preview: prompt, preview_sender: 'question', last_activity_at: ago(i + 2),
      agent: ['Claude Code', 'Codex', 'Antigravity'][i % 3],
    }));
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', colorScheme: engine === 'webkit' ? 'dark' : 'light', deviceScaleFactor: 1, serviceWorkers: 'block' });
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.replace('/api/v1', '');
      const json = (v) => route.fulfill({ json: v, headers: { date: new Date().toUTCString() } });
      if (p === '/auth/status') return json({ authenticated: true, user, attachments_enabled: true, features: [], push_enabled: false, signup: 'open', version: 'test' });
      if (p === '/me') return json({ auth: 'session', user, counts: { pending_questions: questions.length, unread_threads: 1, attention: 2 }, features: [], push_enabled: false, attachments_enabled: true, version: 'test' });

      assert.equal(route.request().method(), 'GET');
      if (p === '/threads') return json({ threads });
      if (p === '/questions') return json({ questions });
      if (p === '/events') return new Promise(() => {});
      return json({ sessions: [], connectors: [], resources: [], artifacts: [], tokens: [], subscriptions: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    await page.goto(base + '/');
    const cards = page.locator('.inbox-questions .question');
    await cards.nth(1).waitFor();
    assert.equal(await cards.count(), 2);
    await capture('pending');
    const checkHeading = () => page.locator('.questions-toggle').evaluate(el =>
      el.scrollWidth <= el.clientWidth && el.clientHeight <= 44);
    assert.ok(await checkHeading());
    const browse = page.getByRole('button', { name: 'View 6 pending questions' });
    const dialog = page.getByRole('dialog', { name: 'Pending questions' });
    const field = dialog.getByRole('searchbox');
    const choices = dialog.locator('.question-choice');
    await browse.locator('.question-countdown').waitFor();
    await cards.first().locator('textarea').fill('I like the lake');
    await browse.click();
    await dialog.getByText('Draft').waitFor();
    assert.equal(await choices.count(), 6);
    assert.match(await choices.first().textContent(), /Cloud migration/);
    await capture('list');
    const inputY = async () => (await field.boundingBox()).y;
    const top = await inputY();
    await field.fill('nonsense');
    await dialog.getByText('No matching questions').waitFor();
    assert.ok(Math.abs(await inputY() - top) < 2, 'filtering keeps the search box still');
    await field.press('Escape');
    assert.equal(await field.inputValue(), '');
    await field.fill('codex');
    assert.equal(await choices.count(), 2);
    await field.fill('maintenance');
    assert.equal(await choices.count(), 1);
    await field.press('ArrowDown');
    await capture('filter');
    await page.keyboard.press('Enter');
    const focused = id => page.waitForFunction(id => {
      const el = document.activeElement;
      return el?.dataset.questionId === id && el.getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom - 1 &&
        el.getBoundingClientRect().bottom <= innerHeight;
    }, id);
    await focused('q4');
    await capture('jump');
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.questions-toggle').click();
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      await capture('folded');
      assert.ok(await checkHeading());
      assert.ok(await page.locator('.questions-heading').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await browse.click();
    await field.fill('trail journal');
    await dialog.getByText('Draft').click();
    await focused('q0');
    assert.equal(await cards.first().locator('textarea').inputValue(), 'I like the lake');
    await capture('draft');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Closing five questions elsewhere leaves the remaining draft usable.
    await browse.click();
    await dialog.waitFor();
    await page.evaluate(questions => {
      for (const q of questions) {
        const data = JSON.stringify({ question: { ...q, status: 'cancelled' } });
        window.stream.dispatchEvent(new MessageEvent('question.cancelled', { data }));
      }
    }, questions.slice(1));
    await dialog.getByText('Draft').waitFor();
    assert.equal(await choices.count(), 1);
    await choices.first().click();
    await focused('q0');
    assert.equal(await page.locator('.inbox-question-list').count(), 0);
    assert.equal(await cards.first().locator('textarea').inputValue(), 'I like the lake');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS multiple pending questions');
} finally {
  await browser.close();
  await server.close();
}
