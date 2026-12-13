#!/usr/bin/env node
// Question cards on phone, tablet and desktop, against mocked
// APIs: Dismiss asks once, says nothing is sent, and then makes exactly one
// request, POST /questions/{id}/dismiss. No answer and no message is posted
// on the user's behalf, the card leaves the "needs you" list, and in the
// thread it reads as dismissed with nothing sent. Also exercise keyboard
// input, multi-select, navigation with an unsent answer and a pending send.
//
//   FINALECHAT_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/test-question-dismiss-browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-question-dismiss';
await mkdir(shots, { recursive: true });

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const makeThread = () => ({
  id: 'b', external_id: 'demo:b', title: 'Release 1.2', agent: 'eagent', meta: {}, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(5), last_read_at: ago(0),
  archived_at: null, muted: false, preview: 'Promote to production?', preview_sender: 'question', unread_count: 0, pending_questions: 1,
  description: 'Shipping 1.2 to production. Staging is green; waiting on approval.', summary: 'Shipping 1.2 to production. Staging is green; waiting on approval.', title_pinned: false, description_pinned: false, activity: null,
});
const makeQuestion = () => ({ id: 'q1', thread_id: 'b', prompt: 'Staging is green. Promote to production?', options: [{ label: 'Ship it', description: 'Promote the same image' }, { label: 'Hold', description: 'Wait for me to look' }], allow_freeform: true, multi_select: false, status: 'pending', answer: null, meta: {}, created_at: ago(5), answered_at: null, expires_at: new Date(Date.now() + 3600000).toISOString() });
const messages = [{ id: 'm1', thread_id: 'b', sender: 'agent', origin: 'token', body: 'Staging is green on every check.', format: 'markdown', importance: 'normal', meta: {}, attachments: [], created_at: ago(6) }];

const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1280, 900]]) {
    let thread = makeThread();
    let question = makeQuestion();
    const writes = [];
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    let fail = true;
    let holdCounts = false;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    page.setDefaultTimeout(6500);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
        if (window.blockCopy) throw Error('No clipboard access');
        window.copied = text;
      } } });
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.replace('/api/v1', '');
      const json = (v) => route.fulfill({ json: v, headers: { date: new Date().toUTCString() } });
      const pending = question.status === 'pending' ? 1 : 0;
      if (req.method() !== 'GET' && p !== '/threads/b/read') writes.push(`${req.method()} ${p}`);
      if (p === '/questions/' + question.id + '/answer' && req.method() === 'POST') {
        if (fail) return route.fulfill({ status: 503, json: { error: { message: 'Please retry', code: 'busy' } } });
        await delayed;
        const answer = req.postDataJSON();
        question = { ...question, status: 'answered', answer, answered_at: new Date().toISOString() };
        const body = answer.text || answer.selected.join(', ');
        thread = { ...thread, pending_questions: 0, preview_sender: 'user', preview_origin: 'session', preview: body };
        return json({ question, thread, message: { ...messages[0], id: 'response', sender: 'user', origin: 'session', body, meta: { kind: 'answer', question_id: question.id } } });
      }
      if (p === '/questions/q1/dismiss' && req.method() === 'POST') {
        question = { ...question, status: 'dismissed', answered_at: new Date().toISOString() };
        thread = { ...thread, pending_questions: 0 };
        return json({ question });
      }
      if (p === '/auth/status') return json({ authenticated: true, user, attachments_enabled: true, features: [], push_enabled: false, signup: 'open', version: 'test' });
      if (p === '/me') return json({ auth: 'session', user, counts: { pending_questions: pending, unread_threads: 0, attention: pending }, features: [], push_enabled: false, attachments_enabled: true, version: 'test' });
      if (p === '/counts' && holdCounts) return new Promise(() => {});
      if (p === '/counts') return json({ counts: { pending_questions: pending, unread_threads: 0, attention: pending } });
      if (p === '/threads') return json({ threads: url.searchParams.get('archived') ? [] : [thread] });
      if (p === '/threads/b') return json({ thread });
      if (p === '/threads/b/read') return json({ thread });
      if (p === '/threads/b/messages') return json({ messages, has_more: false, thread_id: 'b' });
      if (p === '/threads/b/questions') return json({ questions: [question] });
      if (p === '/questions') return json({ questions: question.status === 'pending' ? [question] : [] });
      if (p === '/live-sessions') return json({ sessions: [] });
      if (p === '/events') return new Promise(() => {}); // held open, like the real stream
      return json({ connectors: [], resources: [], artifacts: [], tokens: [], subscriptions: [] });
    });
    await page.addInitScript(() => { try { localStorage.setItem('fc.setup.dismissed', '1'); } catch {} });

    // In the inbox: the card, its Dismiss, and the one question it asks.
    await page.goto(base + '/');
    const card = page.locator('.question[data-question-id="q1"]');
    await card.waitFor();
    const first = card.getByRole('radio').first();
    const last = card.getByRole('radio').last();
    await first.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await last.getAttribute('aria-checked'), 'true');
    assert.ok(await last.evaluate(el => el === document.activeElement));
    await page.keyboard.press('ArrowRight');
    assert.equal(await first.getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Space');
    assert.equal(await card.getByRole('radio', { checked: true }).count(), 0);
    await card.locator('.q-foot button').click();
    await card.locator('.q-confirm').waitFor();
    await page.keyboard.press('Escape');
    await card.locator('.q-confirm').waitFor({ state: 'detached' });
    assert.ok(await card.locator('.q-foot button').evaluate(el => el === document.activeElement));
    await card.locator('.q-foot button', { hasText: /^Dismiss$/ }).click();
    const confirm = card.locator('.q-confirm');
    await confirm.waitFor();
    assert.equal((await confirm.locator('span').first().textContent()).trim(), 'Dismiss this question? Nothing is sent to the agent.');
    await page.screenshot({ path: `${shots}/${name}-confirm.png` });
    assert.deepEqual(writes, [], 'asking to dismiss sends nothing');

    // Keep backs out; nothing was sent.
    await confirm.locator('button', { hasText: /^Keep$/ }).click();
    await confirm.waitFor({ state: 'detached' });
    assert.deepEqual(writes, []);

    // Dismiss for real: one request, and it is the dismissal.
    await card.locator('.q-foot button', { hasText: /^Dismiss$/ }).click();
    await card.locator('.q-confirm button', { hasText: /^Dismiss$/ }).click();
    await page.locator('.toast', { hasText: 'Dismissed. Nothing was sent to the agent.' }).waitFor();
    await card.waitFor({ state: 'detached' });
    assert.deepEqual(writes, ['POST /questions/q1/dismiss'], 'a dismissal is the only thing sent: no answer, no message');
    await page.screenshot({ path: `${shots}/${name}-dismissed-inbox.png` });

    // In the thread the card is closed and says what happened.
    await page.goto(base + '/t/b');
    const closed = page.locator('.question[data-question-id="q1"]');
    await closed.waitFor();
    assert.match(await closed.getAttribute('class'), /\bresolved\b/);
    assert.equal((await closed.locator('.q-eyebrow').textContent()).trim(), 'Dismissed');
    assert.equal((await closed.locator('.q-answer.gone').textContent()).trim(), 'You dismissed this question. Nothing was sent.');
    assert.equal(await closed.locator('.q-option').count(), 0);
    assert.deepEqual(writes, ['POST /questions/q1/dismiss']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow');
    await page.screenshot({ path: `${shots}/${name}-dismissed-thread.png` });
    // An answer started in the inbox can be finished inside the thread.
    thread = makeThread();
    question = {
      ...makeQuestion(), id: 'q2', prompt: 'Which checks should I run before shipping?', multi_select: true,
      options: ['Phone layout', 'Keyboard navigation', 'Color contrast', 'Offline access', 'Page speed', 'Screen readers', 'Tablet layout'].map(label => ({ label })),
    };
    const multi = page.locator('.question[data-question-id="q2"]');
    const input = multi.locator('.q-free textarea');
    const checks = multi.getByRole('checkbox', { checked: true });
    const note = 'Please also check dark mode.';
    const shot = async (kind) => {
      const file = `${shots}/${name}-${kind}.png`;
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    // The largest chat text used to put nearly the entire Send button
    // behind Latest in a thread opened from the inbox.
    if (name === 'phone') await page.evaluate(() => localStorage.setItem('fc.chatSize', 'Extra large'));
    await page.goto(base + '/');
    await multi.getByRole('checkbox', { name: 'Phone layout' }).click();
    await multi.getByRole('checkbox', { name: 'Color contrast' }).click();
    await input.fill(note);
    await shot('multi');
    const review = page.getByRole('dialog', { name: 'Review answer' });
    const inspect = multi.getByRole('button', { name: /^Review [0-9]+ selected/ });
    const sendReview = review.getByRole('button', { name: 'Send answer' });
    await inspect.click();
    await review.getByText(note).waitFor();
    assert.deepEqual(await review.getByRole('checkbox').allTextContents(), ['Phone layout', 'Color contrast']);
    await shot('review');
    const phoneChoice = review.getByRole('checkbox', { name: 'Phone layout' });
    await phoneChoice.click();
    await review.getByText('1 selected').waitFor();
    await shot('review-change');
    await phoneChoice.click();
    await page.keyboard.press('Escape');
    await review.waitFor({ state: 'detached' });
    assert.equal(await checks.count(), 2);
    assert.deepEqual(writes, ['POST /questions/q1/dismiss']);
    await multi.locator('.q-agent').click();
    await page.locator('#message-m1').waitFor();
    assert.equal(await checks.count(), 2);
    assert.equal(await input.inputValue(), note);
    await multi.getByText('2 of 7 selected').waitFor();
    const visible = el => {
      const rect = el.getBoundingClientRect();
      const center = rect.x + rect.width / 2;
      return [rect.top + 2, rect.bottom - 2].every(y => el.contains(document.elementFromPoint(center, y)));
    };
    const submit = multi.locator('.q-send');
    await page.waitForFunction(visible, await submit.elementHandle());
    assert.ok(await multi.locator('.q-prompt').evaluate(visible));
    assert.ok(await multi.locator('.q-foot button').evaluate(visible));
    await shot('thread');
    if (name === 'phone') {
      await page.evaluate(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: -150 }));
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(550);
      assert.equal(await page.evaluate(() => scrollY), 0, 'a delayed scroll overrode the reader');
      await page.setViewportSize({ width: 320, height: 568 });
      await page.getByRole('button', { name: 'Jump to pending question' }).click();
      await page.waitForFunction(() => document.activeElement.dataset.questionId === 'q2');
      assert.ok(await multi.locator('.q-prompt').evaluate(visible));
    }
    await multi.getByRole('button', { name: /more options/ }).click();
    await page.waitForFunction(() => document.activeElement.textContent === 'Screen readers');
    await page.keyboard.press('Space');
    if (name === 'phone') {
      await shot('narrow-option');
      const option = multi.getByRole('checkbox', { name: 'Screen readers' });
      assert.ok(await option.evaluate(visible), 'revealed option should clear the composer');
      await input.focus();
      await input.press('Tab');
      await page.waitForFunction(() => document.activeElement.classList.contains('q-send'));
      await shot('narrow-send');
      assert.ok(await submit.evaluate(visible), 'focused Send should clear the composer');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await review.getByText('3 selected').waitFor();
      await shot('narrow-review');
      assert.ok(await review.getByText(note).evaluate(visible));
      await page.setViewportSize({ width: 640, height: 320 });
      const toNote = review.getByRole('button', { name: 'Jump to your note' });
      await toNote.waitFor();
      await shot('short-review');
      await toNote.click();
      await shot('short-note');
      assert.ok(await review.getByText(note).evaluate(visible));
      assert.ok(await sendReview.evaluate(visible));
      await review.getByRole('button', { name: 'Back to edit' }).click();
      await review.waitFor({ state: 'detached' });
      await page.setViewportSize({ width, height });
    }
    await page.goBack();
    await multi.locator('.q-agent').waitFor();
    assert.equal(await checks.count(), 3, 'a restored choice beyond the fold must be visible');
    await multi.getByRole('button', { name: 'Clear choices' }).click();
    assert.equal(await checks.count(), 0);
    assert.equal(await input.inputValue(), note);
    await multi.getByRole('checkbox', { name: 'Keyboard navigation' }).click();
    await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
    assert.deepEqual(writes, ['POST /questions/q1/dismiss']);

    // A failed send keeps the draft. Until the retry settles, neither card
    // permits a second action, including after a route change.
    await input.press('Control+Enter');
    await page.getByText('Please retry').waitFor();
    assert.equal(await input.inputValue(), note);
    assert.equal(await checks.count(), 1);
    fail = false;
    await multi.getByRole('checkbox', { name: 'Page speed' }).click();
    await inspect.click();
    await review.getByRole('checkbox', { name: 'Page speed' }).click();
    await sendReview.click();
    await review.waitFor({ state: 'detached' });
    await multi.locator('.q-agent').click();
    await page.locator('#message-m1').waitFor();
    assert.ok(await multi.locator('.q-send').isDisabled());
    assert.ok(await multi.locator('.q-foot button').isDisabled());
    assert.ok(await input.isDisabled());
    release();
    await multi.locator('.q-answer').waitFor();
    assert.equal(question.answer.text, note);
    assert.deepEqual(question.answer.selected, ['Keyboard navigation']);
    assert.deepEqual(writes, ['POST /questions/q1/dismiss', 'POST /questions/q2/answer', 'POST /questions/q2/answer']);
    assert.equal(await page.getByText('Answer sent').count(), 0, 'the thread already shows the resolved question');

    const details = page.getByRole('dialog', { name: 'Answer details' });
    const copyAnswer = details.getByRole('button', { name: 'Copy answer' });
    await multi.getByRole('button', { name: 'Answer details' }).click();
    await details.getByText(note).waitFor();
    await shot('answer-note');
    await copyAnswer.click();
    await page.waitForFunction(expected => window.copied === expected, 'Keyboard navigation\n\n' + note);
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'detached' });

    // No note or checked choices means there is nothing to send. Restore
    // checked items in the order the reader reviewed, even after clearing all.
    const choices = ['Light, dark and system', 'تنبيهات المتصفح', 'System logs', 'Desktop sidebar', 'Phone setup',
      'Search results', 'Folders', 'Draft recovery', 'Detailed review of ' + 'x'.repeat(120)];
    question = { ...makeQuestion(), id: 'q-review', prompt: 'Which parts should I include in the walkthrough?',
      options: choices.map((label, i) => ({ label, description: i === 0 ? 'Use the theme set on this device.' : '' })), allow_freeform: false, multi_select: true };
    if (name === 'tablet') await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto(base + '/');
    const many = page.locator('[data-question-id="q-review"]');
    await many.getByRole('button', { name: /more options/ }).click();
    for (const option of await many.getByRole('checkbox').all()) await option.click();
    const showReview = many.getByRole('button', { name: 'Review 9 selected choices' });
    await showReview.click();
    assert.deepEqual(await review.getByRole('checkbox').allTextContents(), choices);
    await shot('review-many');
    assert.ok(await review.evaluate(el => Array.from(el.querySelectorAll('button, .answer-scroll')).every(
      node => node.scrollWidth <= node.clientWidth + 1)));
    for (const option of await review.getByRole('checkbox').all()) await option.click();
    assert.ok(await sendReview.isDisabled());
    await review.getByText('0 selected').waitFor();
    await review.getByRole('checkbox').nth(2).click();
    await review.getByRole('checkbox').first().click();
    assert.ok(await sendReview.isEnabled());
    await sendReview.click();
    await page.locator('.toast.success', { hasText: 'Answer sent' }).waitFor();
    assert.deepEqual(question.answer.selected, [choices[0], choices[2]]);
    assert.deepEqual(writes.slice(3), ['POST /questions/q-review/answer']);

    await page.getByRole('button', { name: 'View answer' }).click();
    const openDetails = many.getByRole('button', { name: 'Answer details' });
    await openDetails.waitFor();
    assert.deepEqual(await many.locator('.answered-choices li').allTextContents(), [choices[0], choices[2]]);
    await shot('answered');
    await openDetails.click();
    await details.getByText('Use the theme set on this device.').waitFor();
    assert.equal(await details.locator('time').count(), 2);
    assert.equal(await details.locator('.answer-alternative').count(), 7);
    await shot('answer-details');
    await details.locator('summary').click();
    await details.getByText(choices[1]).waitFor();
    await details.getByText(choices.at(-1)).scrollIntoViewIfNeeded();
    await shot('other-choices');
    assert.ok(await details.locator('.answer-scroll').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.evaluate(() => { window.blockCopy = true; });
    await copyAnswer.click();
    const copied = choices[0] + '\n' + choices[2];
    assert.equal(await details.getByLabel('Text to copy').inputValue(), copied);
    await details.getByRole('button', { name: 'Back to details' }).click();
    await page.evaluate(() => { window.blockCopy = false; });
    await copyAnswer.click();
    await page.waitForFunction(expected => window.copied === expected, copied);
    await details.getByRole('button', { name: 'Copy link' }).click();
    const link = await page.evaluate(() => window.copied);
    assert.equal(link, base + '/t/b?q=q-review');
    await page.goto(link);
    await many.locator('.q-answer').waitFor();
    assert.ok(await many.evaluate(el => el.classList.contains('highlight')));
    assert.deepEqual(writes.slice(3), ['POST /questions/q-review/answer']);

    // From the inbox a successful send removes the card. The confirmation
    // must work before the badge refresh, even for slow keyboard navigation.
    thread = { ...makeThread(), title: 'Release 1.2 · Production rollout and post-release checks' };
    question = { ...makeQuestion(), id: 'q3' };
    if (name === 'phone') await page.setViewportSize({ width: 320, height: 640 });
    if (name === 'tablet') await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto(base + '/');
    const next = page.locator('.question[data-question-id="q3"]');
    await next.getByRole('radio').last().click();
    if (name === 'desktop') await page.clock.install();
    holdCounts = true;
    await next.locator('.q-send').click();
    const receipt = page.locator('.toast.success', { hasText: 'Answer sent' });
    const view = receipt.getByRole('button', { name: 'View answer' });
    await view.waitFor();
    assert.equal(await page.locator('.thread-row .foot-text.outgoing').textContent(), 'You · Hold');
    assert.equal(await receipt.locator('.toast-detail').textContent(), thread.title);
    assert.doesNotMatch(await receipt.textContent(), /Hold/);
    assert.equal(await receipt.evaluate(el => el.scrollWidth > el.clientWidth), false);
    if (name === 'desktop') {
      await view.focus();
      await page.clock.fastForward(9000);
      assert.ok(await view.isVisible());
    }
    await page.waitForTimeout(500);
    await shot('confirmation');
    await view.press('Enter');
    await page.waitForURL(base + '/t/b?q=q3');
    await next.locator('.q-answer', { hasText: 'Hold' }).waitFor();
    assert.equal(await receipt.count(), 0);
    assert.deepEqual(writes.slice(4), ['POST /questions/q3/answer']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow');
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(`PASS question dismissal, keyboard choices, drafts, retry and delayed answer; screenshots in ${shots}`);
} finally {
  await browser.close();
  await server.close();
}
