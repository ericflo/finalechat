#!/usr/bin/env node
// Slow and failed conversation loads with both empty and cached transcripts.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-thread-refresh';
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
  for (const [name, width, height] of [['phone', 320, 680], ['tablet', 820, 1180], ['desktop', 1366, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: name === 'tablet' ? 'dark' : 'light' });
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
      localStorage.setItem('fc.setup.dismissed', '1');
    });
    const project = thread('a', 'Search ranking', { agent: 'Codex' });
    const messages = Array.from({ length: 46 }, (_, i) => ({
      id: 'm'+i, thread_id: 'a', sender: i % 2 ? 'user' : 'agent', origin: i % 2 ? 'session' : 'token',
      format: 'markdown', body: 'Build ' + (i + 312) + ' passed.', created_at: ago(48 - i), meta: {}, attachments: [],
    }));
    [
      'The updated search is on staging.',
      'How many results do I get on a small phone?',
      'Seven full rows on a 390px phone. It used to fit three.',
      'What if a reply is waiting?',
      'You can answer without leaving the list.',
      'Nice. Try it on a tablet too.',
      'I tested both orientations with the keyboard up.',
      'Any problems?',
      'One. Rotation moved a draft offscreen.',
      'Did it keep the text?',
      'Yes, and the caret stayed where I left it.',
      'Let’s ship that.',
      'Title matches now come first. The most recent conversation breaks a tie.',
      'How does that work on a phone?',
      'You can still see the project name when the title wraps.',
      'Please check the tablet layout as well.',
      'Two columns fit in landscape. In portrait, results fill the screen.',
      'What about keyboard navigation?',
      'Arrow keys move through the results, and Enter opens a conversation.',
      'Can we test it with dark mode?',
    ].forEach((body, i) => { messages[26 + i].body = body; });
    messages.at(-5).saved = true;
    const original = {
      id: 'original', thread_id: 'a', prompt: 'Which result should appear first?',
      options: [{ label: 'Exact title', description: 'Prefer a match in the conversation title.' }, { label: 'Newest' }],
      allow_freeform: false, multi_select: false, status: 'pending', answer: null, meta: {},
      created_at: ago(590), answered_at: null, expires_at: new Date(Date.now() + 3600000).toISOString(),
    };
    const recent = Array.from({ length: 500 }, (_, i) => ({
      ...original, id: 'recent-' + i, prompt: 'Sort by name?', status: 'cancelled', created_at: ago(570 - i),
    }));
    let link = '';
    const lookups = [];
    let replies = 0;
    let mode = 'wait';
    let release;
    const hold = () => new Promise(resolve => { release = resolve; });
    let gate = hold();
    let pages = 0;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/v1')) return route.continue();
      const p = url.pathname.slice(7);
      const json = data => route.fulfill({ json: data });
      if (p === '/auth/status') return json({ authenticated: true, user, features: [] });
      if (p === '/me') return json({ user, counts: { unread_threads: 0 }, features: [] });
      if (p === '/counts') return json({ counts: { pending_questions: 0, unread_threads: 0, attention: 0 } });
      if (p === '/threads') return json({ threads: [project] });
      if (p === '/threads/a') return json({ thread: project });
      if (p === '/threads/a/messages') {
        pages++;
        if (mode === 'wait') await gate;
        if (mode === 'fail') return route.fulfill({ status: 503, json: { error: { message: 'Temporarily unavailable' } } });
        const after = url.searchParams.get('after');
        const from = after ? messages.findIndex(m => m.id === after) + 1 : 0;
        return json({ messages: messages.slice(from), has_more: !!link });
      }
      if (p === '/threads/a/questions') return json({ questions: link ? recent : [] });
      if (p === '/questions/original/answer') {
        replies++;
        const answer = route.request().postDataJSON();
        assert.deepEqual(answer.selected, ['Exact title']);
        return json({
          question: { ...original, status: 'answered', answer, answered_at: ago(0) }, thread: project,
          message: { ...messages[1], id: 'reply', body: 'Exact title', meta: { kind: 'answer', question_id: 'original' }, created_at: ago(0) },
        });
      }
      if (p.startsWith('/questions/')) {
        lookups.push(p);
        if (link === 'failed') return route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } });
        if (link === 'other') return json({ question: { ...original, thread_id: 'b', prompt: 'Wrong thread' } });
        if (link === 'missing') return route.fulfill({ status: 404, json: {} });
        if (link === 'wait') await gate;
        return json({ question: original });
      }
      return json({ questions: [], sessions: [], resources: [], connectors: [], artifacts: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto(base + '/t/a');
    await page.locator('.messages .skeleton').first().waitFor();
    await capture('loading');
    mode = 'fail';
    release();
    await button('Try again').waitFor();
    await capture('error');
    mode = 'ok';
    await button('Try again').click();
    await page.locator('#message-m45').waitFor();
    if (name === 'phone') await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(0, 0);
    const fit = await page.evaluate(async () => {
      window.scrollTo(0, document.body.scrollHeight);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const top = document.querySelector('.topbar').getBoundingClientRect().bottom;
      const bottom = document.querySelector('.composer').getBoundingClientRect().top;
      const rows = [...document.querySelectorAll('.msg')];
      return rows.filter(row => {
        const rect = row.getBoundingClientRect();
        return rect.top >= top && rect.bottom <= bottom;
      }).length;
    });
    await capture('conversation');
    assert.ok(fit >= ({ phone: 11, tablet: 18, desktop: 14 })[name], name + ' fits only ' + fit + ' messages');
    if (name === 'phone') await page.setViewportSize({ width, height });
    const draft = page.locator('.composer textarea');
    await draft.fill('Keep the keyboard shortcuts.');
    await button('Back').click();
    await page.locator('.thread-page').waitFor({state: 'detached'});
    mode = 'fail';
    const failed = page.waitForResponse(r => r.status() === 503);
    await page.locator('a[href="/t/a"]').first().click();
    await failed;
    await page.locator('#message-m45').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const retry = button('Retry loading messages');
    await retry.waitFor();
    await capture("cached");
    assert.equal(await draft.inputValue(), 'Keep the keyboard shortcuts.');
    mode = 'wait';
    gate = hold();
    const count = pages;
    await retry.click();
    await page.getByText('Checking for new messages…', { exact: true }).waitFor();
    await capture('retry');
    assert.equal(pages, count + 1);
    const line = page.locator('#message-m22');
    await line.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await button('Jump to latest').waitFor();
    const position = () => line.evaluate(el => el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom);
    const offset = await position();
    messages.push({ ...messages[44], id: 'fresh', created_at: ago(0), body: 'Dark mode looks good.' });
    mode = 'ok';
    release();
    await page.locator('#message-fresh').waitFor();
    await page.getByText('Checking for new messages…', { exact: true }).waitFor({state:'detached'});
    assert.equal(await retry.count(), 0);
    assert.ok(Math.abs(await position() - offset) < 2, 'retry retains the reading line');
    assert.equal(await draft.inputValue(), 'Keep the keyboard shortcuts.');
    await button('Read 1 new message').click();
    await capture('caught-up');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    // Most links should open without an extra request. Older links may
    // need a fetch even before the first page of messages is expanded.
    const linked = base + '/t/a?q=original';
    const card = page.locator('[data-question-id=original]');
    const notice = page.locator('.linked-question-state');
    link = 'recent';
    await page.goto(base + '/t/a?q=recent-17');
    await page.locator('[data-question-id=recent-17].highlight').waitFor();
    assert.deepEqual(lookups, []);
    link = 'failed';
    await page.goto(linked);
    await notice.getByRole('button', { name: 'Retry' }).waitFor();
    await capture('question-retry');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    link = 'ok';
    await button('Retry').click();
    await card.getByRole('radio').first().waitFor();
    await capture('linked-question');
    assert.ok(await card.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.composer').getBoundingClientRect().top));
    assert.deepEqual(lookups, ['/questions/original', '/questions/original']);
    await card.getByRole('radio').first().click();
    await card.locator('.q-send').click();
    await card.locator('.q-answer').waitFor();
    assert.equal(replies, 1);
    assert.equal(await card.count(), 1);
    assert.equal(await page.locator('#message-reply').count(), 0);
    await capture('linked-answer');
    for (link of ['other', 'missing']) {
      await page.goto(linked);
      await notice.getByText(/isn’t available/).waitFor();
      assert.equal(await card.count(), 0);
      assert.equal(await page.getByText('Wrong thread').count(), 0);
      assert.equal(await button('Retry').count(), 0);
      await button('Close question link').click();
      await page.waitForURL(base + '/t/a');
      await notice.waitFor({ state: 'detached' });
    }
    link = 'wait';
    gate = hold();
    const pending = page.waitForRequest(base + '/api/v1/questions/original');
    await page.goto(linked);
    await pending;
    await notice.getByText(/Loading linked/).waitFor();
    await page.waitForFunction(() => window.stream);
    await page.evaluate(question => {
      window.stream.dispatchEvent(new MessageEvent('question.cancelled', {
        data: JSON.stringify({ question: { ...question, status: 'cancelled' } }),
      }));
    }, original);
    await card.getByText('The agent withdrew this question.').waitFor();
    release();
    await notice.waitFor({ state: 'detached' });
    assert.equal(await card.count(), 1);
    assert.equal(await card.getByRole('radio').count(), 0);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS loading, failed transcript refresh, retry, drafts, older question links and live resolutions');
} finally {
  await browser.close();
  await server.close();
}
