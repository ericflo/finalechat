#!/usr/bin/env node
// A thread with controlled delivery delays. No requests leave the fixture.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-composer';
await mkdir(shots, { recursive: true });

const now = () => new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const user = { id: 'u1', email: 'u@example.com', display_name: 'U', settings: { notify_all_messages: false, remote_mode: false }, created_at: ago(9000) };
const relayMeta = (state, extra = {}) => ({ name: 'claude', agent: 'claude', profile: 'claude', label: 'Claude Code · Fable 5.2 xhigh', model: 'fable', effort: 'xhigh', state, autopilot: false, autopilot_until: '', target: 'eagent-relay-1-claude', attach: 'eagent relays attach eagent-relay-1-claude', notify_done: false, switch_profiles: ['antigravity', 'codex', 'pi'], ...extra });
const thread = (id, meta) => ({
  id, external_id: `eagent:${id}`, title: 'Search ranking', agent: 'eagent', meta, created_at: ago(600), updated_at: ago(1), last_activity_at: ago(1), last_read_at: ago(0),
  archived_at: null, muted: false, preview: 'Claude is editing rank.go.', preview_sender: 'agent', unread_count: 0, pending_questions: 0,
  description: 'Reworking the ranking weights.', summary: 'Reworking the ranking weights.', title_pinned: false, description_pinned: false, activity: null,
});
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1280, 900]]) {
    const threads = { work: thread('work', { relay: relayMeta('working') }) };
    const messages = [
      { id: 'a', thread_id: 'work', sender: 'agent', body: 'The new ranking is ready to try. Results now favor exact matches.', format: 'text', meta: {}, created_at: ago(10) },
      { id: 'b', thread_id: 'work', sender: 'user', body: 'Does it work with short queries?', format: 'text', meta: {}, created_at: ago(8) },
      { id: 'f', thread_id: 'work', sender: 'agent', body: '', format: 'text', meta: {}, created_at: ago(7),
        attachments: [{ id: 'log', kind: 'file', size: 23450, filename: 'search_results.csv', url: '/api/v1/attachments/log' }] },
      { id: 'c', thread_id: 'work', sender: 'agent', body: '**All 42 tests passed.**\n\nThe two-letter queries now return results in 30 ms.', format: 'markdown', meta: {}, created_at: ago(6) },
    ];
    const sent = [];
    let release, holdSend;
    const delay = new Promise(resolve => { release = resolve; });
    let fail = false;
    let uploads = 0, uploadFail = false, holdUpload;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== base) throw Error('Unexpected outbound request ' + url.origin);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.replace('/api/v1', '');
      const json = (v, status = 200) => route.fulfill({ status, json: v, headers: { date: new Date().toUTCString() } });
      if (p === '/auth/status') return json({ authenticated: true, user, attachments_enabled: true, features: [], push_enabled: false, signup: 'open', version: 'test' });
      if (p === '/me') return json({ auth: 'session', user, counts: { pending_questions: 0, unread_threads: 0, attention: 0 }, features: [], push_enabled: false, attachments_enabled: true, version: 'test' });
      if (p === '/threads') return json({ threads: Object.values(threads) });
      if (p === '/questions') return json({ questions: [] });
      if (p === '/live-sessions') return json({ sessions: Object.values(threads).filter((x) => x.meta.relay?.state !== 'exited').map((x) => ({ thread_id: x.id, resource_id: 'r-' + x.id, connector_id: 'c1', label: x.title })) });
      if (p === '/events') return new Promise(() => {});
      const t = p.match(/^\/threads\/(\w+)$/);
      if (t) return json({ thread: threads[t[1]] });
      const m = p.match(/^\/threads\/(\w+)\/messages$/);
      if (m && req.method() === 'POST') {
        const body = req.postDataJSON();
        sent.push(body);
        if (sent.length === 1) await delay;
        if (holdSend) await holdSend;
        if (fail) return json({ error: { message: 'Could not deliver', code: 'busy' } }, 503);
        const message = { ...messages[1], origin: 'session', meta: body.meta ?? {}, format: 'markdown', id: 'sent' + sent.length, body: body.body, created_at: now() };
        return json({ message, thread: threads.work, created: true }, 201);
      }
      if (m) return json({ messages, has_more: false });
      if (p.endsWith('/attachments')) {
        if (uploadFail) return json({ error: { message: 'The connection was interrupted.' } }, 503);
        if (holdUpload) await holdUpload;
        return json({ attachments: [{ id: 'file' + (++uploads), kind: 'file' }] });
      }
      return json({ questions: [], artifacts: [], resources: [], connectors: [] });
    });
    await page.goto(base + '/t/work');
    const input = page.locator('.composer textarea');
    const send = page.locator('.send-btn');
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await page.locator('#message-c').waitFor();
    const wrap = page.locator('.composer-wrap');
    const emptyStop = await page.locator('.stop-btn').boundingBox();
    const emptyField = await input.boundingBox();
    const emptyHeight = (await wrap.boundingBox()).height;
    assert.ok(emptyHeight < 70, 'empty relay composer fits in one row');
    assert.ok(await send.isHidden());
    assert.ok(await page.getByRole('button', { name: 'To Claude. Change who gets it' }).isVisible());
    await page.screenshot({ path: path.join(shots, name + '-reading.png') });
    await input.press('a');
    assert.equal(await input.inputValue(), 'a');
    assert.ok(await input.evaluate(el => document.activeElement === el));
    assert.ok(await send.isEnabled());
    const drafting = await input.boundingBox();
    assert.equal(drafting.x, emptyField.x, 'the first character stays at the cursor');
    assert.equal(drafting.y, emptyField.y);
    if (name === 'phone') {
      assert.deepEqual(await page.locator('.stop-btn').boundingBox(), emptyStop, 'Stop stays clear of Expand');
    } else {
      assert.equal((await wrap.boundingBox()).height, emptyHeight, 'the conversation stays in place');
      const controls = await page.locator('.composer button:visible').evaluateAll(elements =>
        elements.map(el => el.getBoundingClientRect()).sort((a, b) => a.x - b.x));
      assert.ok(controls.every((rect, i) => !i || rect.x >= controls[i - 1].right), 'separate hit areas');
    }
    await input.press('Backspace');
    assert.equal((await wrap.boundingBox()).height, emptyHeight);
    assert.ok(await input.evaluate(el => document.activeElement === el));
    const add = file => page.locator('.composer input[type=file]').setInputFiles({ name: file, mimeType: 'text/plain', buffer: Buffer.from(file) });
    const reply = async id => {
      const msg = page.locator('#message-' + id);
      const more = msg.getByRole('button', { name: 'More message actions' });
      if (!await more.count()) return msg.getByRole('button', { name: 'Reply to message' });
      await more.click();
      const option = page.getByRole('dialog', { name: 'Message actions' }).getByRole('button', { name: 'Reply to message' });
      await option.waitFor();
      return option;
    };
    const tapReply = async id => {
      const button = await reply(id);
      await button.click();
    };
    const reuse = async id => {
      const source = page.locator('#message-' + id);
      const more = source.locator('.message-more');
      if (await more.count()) await more.click();
      const scope = await more.count() ? page.getByRole('dialog', { name: 'Message actions' }) : source;
      await scope.getByRole('button', { name: 'Reuse text' }).click();
    };
    const quote = page.locator('#quoted-text');
    const draftSource = quote.getByRole('button', { name: /^View original message/ });
    const sourceSheet = page.getByRole('dialog', { name: 'Original message' });
    const remove = page.getByRole('button', { name: 'Remove quote' });
    assert.equal(await page.locator('#message-b .message-action.labeled').count(), 0);
    const body = page.locator('#message-c .body p').last();
    const pointer = (type, x, y = 200, extra = {}) => body.dispatchEvent(type, {
      pointerType: name === 'desktop' ? 'mouse' : 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y, ...extra,
    });
    // A swipe must start horizontally, away from navigation edges, and
    // stay committed through release. Native cancel and pinch abort it.
    for (const [x, dx, dy, end] of [[width-8, -90, 0, 'cancel'], [196, -15, 60], [196, -25, 0], [196, -80, 0, 'cancel'], [196, -80, 0, 'pinch'], [196, -80, 0, 'reverse']]) {
      await pointer('pointerdown', x);
      await pointer('pointermove', x + dx, 200 + dy);
      if (end === 'pinch') await pointer('pointerdown', 160, 240, { pointerId: 2, isPrimary: false });
      if (end === 'reverse') await pointer('pointermove', x - 20);
      await pointer(end === 'cancel' ? 'pointercancel' : 'pointerup', end === 'reverse' ? x - 20 : x + dx, 200 + dy);
      if (end === 'pinch') await pointer('pointerup', 160, 240, { pointerId: 2, isPrimary: false });
      assert.equal(await quote.count(), 0);
      assert.equal(await page.locator('.swipe-reply.dragging').count(), 0);
    }
    if (name === 'desktop') {
      await pointer('pointerdown', 180);
      await pointer('pointermove', 80);
      await pointer('pointerup', 80);
      assert.equal(await quote.count(), 0, 'mouse text selection must still work');
    } else {
      await page.emulateMedia({ colorScheme: name === 'tablet' ? 'dark' : 'light', reducedMotion: name === 'tablet' ? 'reduce' : 'no-preference' });
      await body.evaluate(el => window.getSelection().selectAllChildren(el));
      await pointer('pointerdown', 180);
      await pointer('pointermove', 80);
      await pointer('pointerup', 80);
      assert.equal(await quote.count(), 0, 'a text selection takes precedence');
      await page.evaluate(() => window.getSelection().removeAllRanges());
      await input.fill('Try it on staging');
      await input.blur();
      await body.scrollIntoViewIfNeeded();
      const rect = await body.boundingBox();
      const y = Math.round(rect.y + rect.height / 2);
      // Chromium can also run a full browser touch sequence, including
      // implicit pointer capture and the browser's scroll arbitration.
      const cdp = engine === 'chromium' && await page.context().newCDPSession(page);
      const touch = async (type, x) => cdp ? cdp.send('Input.dispatchTouchEvent', {
        type: { pointerdown: 'touchStart', pointermove: 'touchMove', pointerup: 'touchEnd' }[type],
        touchPoints: type === 'pointerup' ? [] : [{ x, y }],
      }) : pointer(type, x, y);
      await touch('pointerdown', 180);
      for (const x of [162, 140, 110, 98]) await touch('pointermove', x);
      await page.locator('.swipe-reply.ready').waitFor();
      const bounds = await page.locator('#message-c .bubble').boundingBox();
      assert.ok((await body.boundingBox()).x >= 0 && bounds.x + bounds.width <= width, 'swiping should never clip message text');
      await page.screenshot({ path: path.join(shots, name + '-swipe.png'), animations: 'disabled' });
      await touch('pointerup', 98);
      await quote.waitFor();
      if (name === 'tablet') assert.equal(await body.evaluate(el => el.closest('.bubble').getAnimations().length), 0);
      assert.equal(await quote.innerText(), 'All 42 tests passed.');
      assert.equal(await input.inputValue(), 'Try it on staging');
      assert.ok(await input.evaluate(el => document.activeElement === el));
      assert.equal(sent.length, 0);
      await page.screenshot({ path: path.join(shots, name + '-swipe-draft.png'), animations: 'disabled' });
      await remove.click();
      await input.fill('');
      await page.emulateMedia({ reducedMotion: null });
    }
    await tapReply('c');
    assert.equal(await quote.innerText(), 'All 42 tests passed.');
    assert.equal(await input.inputValue(), '');
    assert.ok(await send.isDisabled(), 'a quote alone should not enable Send');
    await input.fill('  Keep my draft');
    if (name !== 'phone') {
      assert.deepEqual(await input.boundingBox(), drafting, 'quoting keeps the caret and editor in place');
      assert.ok((await wrap.boundingBox()).height <= emptyHeight + 56);
    }
    // A select-all immediately after quoting must win over default caret placement.
    const replyToFile = await reply('f');
    await replyToFile.evaluate(async button => {
      button.click();
      document.querySelector('.composer textarea').select();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.ok(await input.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length));
    assert.equal(await quote.innerText(), 'search_results.csv');
    await remove.click();
    assert.equal(await input.inputValue(), '  Keep my draft');
    assert.ok(await input.evaluate(el => document.activeElement === el));
    await tapReply('c');
    await page.getByRole('button', { name: 'Edit quote' }).click();
    assert.equal(await input.inputValue(), '> All 42 tests passed.\n\n  Keep my draft');
    await page.waitForFunction(() => document.querySelector('.composer textarea').selectionStart === 2);
    await page.keyboard.insertText('All checks passed');
    assert.equal(await input.inputValue(), '> All checks passed\n\n  Keep my draft');
    await input.fill('First message');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, ctrlKey: true });
    if (name !== 'phone') await tapReply('c');
    await add('first.txt');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    if (name !== 'phone') {
      assert.ok((await wrap.boundingBox()).height <= emptyHeight + 68, 'attach after quoting');
      await remove.click();
    }
    await tapReply('c');
    if (name === 'phone') {
      assert.ok((await wrap.boundingBox()).height < 160, 'a single file fits beside the recipient');
      assert.equal(await page.locator('.upload-state').getAttribute('data-extension'), 'TXT');
      await page.setViewportSize({ width: 320, height: 420 });
      const summary = page.getByRole('button', {name: /^Reply details.*first.txt/});
      await summary.waitFor();
      assert.ok((await wrap.boundingBox()).height < 100, 'a short screen only needs two rows');
      assert.ok(await summary.locator('[data-files="1"]').isVisible());
      await summary.tap();
      const details = page.getByRole('dialog', { name: 'Reply details' });
      await details.getByRole('button', { name: 'Preview first.txt' }).tap();
      await page.locator('.text-preview pre').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.text-preview').waitFor({ state: 'detached' });
      assert.ok(await details.isVisible(), 'leaving the preview keeps the draft sheet open');
      await page.keyboard.press('Escape');
      await page.setViewportSize({width, height});
    } else {
      assert.deepEqual(await input.boundingBox(), drafting, 'one file and a quote keep the same editor');
      assert.ok((await wrap.boundingBox()).height <= emptyHeight + 68);
    }
    await page.screenshot({ path: path.join(shots, name + '-quoted-file.png'), animations: 'disabled' });
    await remove.click();
    assert.equal(await input.inputValue(), 'First message');
    await send.click();
    assert.ok(await send.isDisabled());
    await input.fill('What about queries with punctuation?');
    await add('next.txt');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    release();
    await page.locator('#message-sent1').waitFor();
    assert.equal(sent[0].body, 'First message');
    assert.equal(sent[0].meta?.['finalechat.reply_to'], undefined, 'editing a quote must detach its link');
    assert.deepEqual(sent[0].attachments, ['file1']);
    assert.equal(await input.inputValue(), 'What about queries with punctuation?');
    assert.deepEqual(await page.locator('.upload-name').allTextContents(), ['next.txt']);
    const file = `${shots}/${name}-follow-up.png`;
    await page.screenshot({ path: file });
    console.log(file);
    await send.click();
    await page.locator('#message-sent2').waitFor();
    assert.deepEqual(sent[1].attachments, ['file2']);
    assert.equal(await input.inputValue(), '');
    assert.equal(await page.locator('.upload-item').count(), 0);

    // A stale retry cannot turn into a send to the wrong person.
    fail = true;
    await input.fill('Retry me');
    await send.click();
    await retry.waitFor();
    await page.locator('.route-pip').click();
    await page.getByRole('menuitemradio', { name: /^eagent/ }).click();
    const review = page.getByRole('button', { name: 'Review', exact: true });
    const failed = page.getByRole('dialog', { name: 'Failed message' });
    const retryOriginal = failed.getByRole('button', { name: 'Retry original' });
    await review.click();
    await failed.getByText(/The recipient changed/).waitFor();
    assert.equal(await retryOriginal.count(), 0);
    assert.match(await failed.locator('.failed-recipient').innerText(), /Claude/);
    await page.screenshot({ path: path.join(shots, name + '-retry-recipient.png'), animations: 'disabled' });
    await failed.getByRole('button', { name: 'Restore recipient' }).click();
    await retry.waitFor();
    assert.match(await page.locator('.route-pip').innerText(), /Claude/);
    assert.equal(sent.length, 3);
    await page.locator('.route-pip').click();
    await page.getByRole('menuitemradio', { name: /^eagent/ }).click();
    await send.click();
    await retry.waitFor();
    await input.fill('Edited text');
    await review.click();
    await retryOriginal.waitFor();
    assert.equal(await failed.locator('.delivery-preview p').innerText(), 'Retry me');
    await page.keyboard.press('Escape');
    await failed.waitFor({ state: 'detached' });
    assert.equal(sent.length, 4);
    await send.click();
    await retry.waitFor();
    fail = false;
    await retry.click();
    await page.locator('#message-sent6').waitFor();
    assert.equal(sent[4].client_key, sent[5].client_key);
    assert.equal(sent[5].meta['eagent.route'], 'eagent');
    assert.equal(await input.inputValue(), '');

    // Only selected text from this message is quoted and the outgoing
    // Markdown stays compatible with agents that read the message body.
    await page.emulateMedia({ colorScheme: name === 'tablet' ? 'dark' : 'light' });
    await page.reload();
    await page.locator('#message-c').waitFor();
    const selected = 'The two-letter queries now return results in 30 ms.';
    await page.locator('#message-c .body p').last().evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await tapReply('c');
    assert.equal(await quote.innerText(), selected);
    await reuse('b');
    assert.equal(await quote.innerText(), selected);
    assert.equal(await input.inputValue(), messages[1].body);
    await input.press('Control+z');
    assert.equal(await input.inputValue(), '');
    assert.equal(await quote.innerText(), selected);
    await input.fill('How fast were they before?');
    await page.screenshot({ path: `${shots}/${name}-quoted-reply.png` });
    console.log(`${shots}/${name}-quoted-reply.png`);
    await input.evaluate(el => el.setSelectionRange(4, 8));
    if (name === 'desktop') await draftSource.click();
    else await draftSource.tap();
    await sourceSheet.getByText('All 42 tests passed.').waitFor();
    assert.equal((await sourceSheet.locator('mark.quoted-passage').allTextContents()).join(''), selected);
    await page.screenshot({ path: `${shots}/${name}-draft-source.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await sourceSheet.waitFor({ state: 'detached' });
    assert.equal(await input.inputValue(), 'How fast were they before?');
    assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'fast');
    assert.equal(await quote.innerText(), selected);
    assert.equal(sent.length, 6);
    await send.click();
    await page.locator('#message-sent7').waitFor();
    assert.equal(sent[6].meta['finalechat.reply_to'], 'c');
    assert.equal(sent[6].body, `> ${selected}\n\nHow fast were they before?`);
    assert.equal(await page.locator('#message-sent7 blockquote').innerText(), selected);
    assert.equal(await quote.count(), 0);
    await page.screenshot({ path: `${shots}/${name}-sent-reply.png` });
    console.log(`${shots}/${name}-sent-reply.png`);

    const sourceButton = page.locator('#message-sent7').getByRole('button', { name: /^View original message/ });
    const position = await page.evaluate(() => scrollY);
    await sourceButton.click();
    await sourceSheet.getByText('All 42 tests passed.').waitFor();
    await sourceSheet.getByText(selected).waitFor();
    assert.equal((await sourceSheet.locator('mark.quoted-passage').allTextContents()).join(''), selected);
    await page.screenshot({ path: `${shots}/${name}-original.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await sourceSheet.waitFor({ state: 'detached' });
    assert.ok(Math.abs(await page.evaluate(() => scrollY) - position) < 2);
    await sourceButton.click();
    await sourceSheet.getByRole('button', { name: 'Show in thread' }).click();
    await page.waitForFunction(() => document.activeElement.id === 'message-c');

    // A keyboard user can choose a recipient, review delivery, and leave
    // either menu without triggering any request.
    const picker = page.locator('.route-pip');
    await picker.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-checked') === 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByPlaceholder('Message eagent…').waitFor();
    assert.equal(await page.locator('.delivery-options').count(), 0);
    await picker.press('Enter');
    await page.getByRole('menuitemradio', { name: /^Claude/ }).press('Escape');
    assert.ok(await picker.evaluate(el => document.activeElement === el));
    await picker.click();
    await page.getByRole('menuitemradio', { name: /^Claude/ }).click();
    const options = page.getByRole('button', { name: 'Send options', exact: true });
    assert.ok(await options.isHidden(), 'delivery controls wait for a draft');
    const followUp = 'Please compare the new ranking with the old version, then summarize where the results differ.';
    await input.fill(followUp);
    assert.ok(await options.isEnabled());
    if (name === 'phone') {
      await page.setViewportSize({ width: 820, height: 390 });
      await page.waitForFunction(() => document.querySelector('.composer textarea').clientHeight < 80);
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => {
        const el = document.querySelector('.composer textarea');
        return el.clientHeight >= el.scrollHeight;
      });
    }
    await add('baseline.csv');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    await reuse('sent7');
    assert.equal(await input.inputValue(), followUp + '\n\n' + sent[6].body);
    await page.screenshot({ path: `${shots}/${name}-reuse-markdown.png`, animations: 'disabled' });
    await input.press('Meta+z');
    assert.equal(await input.inputValue(), followUp);
    await options.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Send to Claude' });
    await sheet.getByText(followUp).waitFor();
    await sheet.getByText('baseline.csv').waitFor();
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Close send options');
    await page.screenshot({ path: `${shots}/${name}-delivery.png`, animations: 'disabled' });
    console.log(`${shots}/${name}-delivery.png`);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    assert.equal(sent.length, 7);
    assert.equal(await input.inputValue(), followUp);
    await options.click();
    await sheet.getByRole('button', { name: /^Send after this turn/ }).click();
    await page.locator('#message-sent8').waitFor();
    assert.equal(sent[7].meta['eagent.delivery'], 'after_turn');
    assert.equal(sent[7].meta['eagent.route'], 'agent');
    assert.deepEqual(sent[7].attachments, ['file3']);
    assert.equal(sent[7].body, followUp);
    await input.fill('Check the baseline first.');
    await send.click({ button: 'right' });
    await sheet.getByRole('button', { name: /^Interrupt and send now/ }).click();
    await page.locator('#message-sent9').waitFor();
    assert.equal(sent[8].meta['eagent.delivery'], 'interrupt');
    assert.equal(sent[8].meta['eagent.route'], 'agent');
    assert.equal(sent.length, 9);

    if (name === 'phone') {
      // A long press must open the menu and its lift must never send.
      await input.fill('Please review this before continuing.');
      const box = await send.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await sheet.waitFor();
      await page.mouse.up();
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      assert.equal(sent.length, 9);
      await page.setViewportSize({ width: 740, height: 320 });
      await input.fill(Array(10).fill('A long line of notes').join('\n'));
      await picker.click();
      await page.getByRole('menuitemradio', { name: /^Claude/ }).waitFor();
      await page.screenshot({ path: `${shots}/landscape-picker.png`, animations: 'disabled' });
      for (const button of await page.getByRole('menuitemradio').all()) {
        assert.ok(await button.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
        }), 'all recipient choices remain reachable in landscape');
      }
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width, height });
    }

    // Backgrounding before the debounce fires must keep exactly this text.
    await tapReply('f');
    await input.fill('Unsent follow-up');
    const saved = '> search_results.csv\n\nUnsent follow-up';
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.draft.reply.u1.work')), saved);
    threads.design = { ...thread('design', {}), title: 'Design review' };
    threads.work.activity = { kind: 'working', text: 'Checking ranking changes', since: ago(2), at: now(), expires_at: ago(-10) };
    await page.reload();
    await page.locator('#message-c').waitFor();
    assert.equal(await input.inputValue(), 'Unsent follow-up');
    assert.equal(await quote.innerText(), 'search_results.csv');
    assert.equal(await page.evaluate(async () => (await import('/src/lib/store.ts')).getState().drafts.work.replyTo), 'f');
    await draftSource.press('Enter');
    await sourceSheet.getByText('search_results.csv', { exact: true }).waitFor();
    await sourceSheet.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await input.inputValue(), 'Unsent follow-up');
    await remove.click();

    // Files belong to this draft. One failed upload must not silently
    // remove the file from the send, even with a keyboard shortcut.
    const captureUpload = async suffix => {
      const file = path.join(shots, name + '-' + suffix + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await input.fill('Please review these two files together.');
    await page.locator('.composer input[type=file]').setInputFiles(path.join(root, 'web/public/icons/icon-192.png'));
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    uploadFail = true;
    await add('notes.txt');
    const retryFile = page.getByRole('button', { name: 'Retry upload of notes.txt' });
    await retryFile.waitFor();
    assert.ok(await send.isDisabled());
    await input.press('Control+Enter');
    assert.equal(sent.length, 9);
    await captureUpload('failed-upload');
    const back = page.getByRole('button', { name: 'Back', exact: true });
    const ranking = page.locator('.thread-row[href="/t/work"]');
    const failedDraft = ranking.locator('.thread-draft[data-kind=failed]');
    await back.click();
    await failedDraft.waitFor();
    assert.equal(await failedDraft.locator('.draft-tag').innerText(), 'Upload failed');
    assert.equal(await failedDraft.locator('.foot-text').innerText(), 'notes.txt');
    assert.equal(await ranking.locator('.live-text').innerText(), 'Checking ranking changes');
    const drafts = page.locator('.drafts-link');
    const draftList = page.getByRole('dialog', { name: 'Drafts', exact: true });
    assert.match(await drafts.innerText(), /Upload failed/);
    assert.equal(await drafts.getAttribute('href'), '/t/work');
    await drafts.click();
    await retryFile.waitFor();
    const details = page.getByRole('dialog', { name: 'Reply details' });
    if (name === 'phone') {
      await tapReply('c');
      const draft = 'Can you also check these?\n\n' + Array(6).fill('• Verify the results').join('\n') + '\n\nThank you!';
      await input.fill(draft);
      const summary = page.getByRole('button', { name: /^Reply details/ });
      await page.setViewportSize({ width: 844, height: 390 });
      await summary.waitFor();
      await page.waitForFunction(() => {
        const el = document.querySelector('.composer textarea');
        return el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      });
      assert.ok(await summary.getByText('Upload failed').isVisible());
      assert.ok(await page.evaluate(() => {
        const header = document.querySelector('.topbar').getBoundingClientRect();
        const composer = document.querySelector('.composer-wrap').getBoundingClientRect();
        return composer.top - header.bottom > 120;
      }), 'the thread should still be readable above a tall draft');
      await captureUpload('compact');
      await summary.tap();
      await details.waitFor();
      assert.equal(await details.locator('#quoted-text').innerText(), 'All 42 tests passed.');
      await captureUpload('compact-details');
      await draftSource.tap();
      await details.waitFor({ state: 'detached' });
      await sourceSheet.getByText('All 42 tests passed.').waitFor();
      assert.equal(await page.getByRole('dialog').count(), 1);
      await captureUpload('compact-source');
      await page.keyboard.press('Escape');
      await sourceSheet.waitFor({ state: 'detached' });
      assert.equal(await input.inputValue(), draft);
      await summary.tap();
      await details.waitFor();
      await page.setViewportSize({ width: 320, height: 568 });
      assert.equal(await details.locator('.upload-item').count(), 2);
      await page.keyboard.press('Escape');
      await details.waitFor({ state: 'detached' });
      await captureUpload('compact-small');
      await summary.press('Enter');
      await details.getByRole('button', { name: 'Edit quote' }).click();
      await details.waitFor({ state: 'detached' });
      await page.waitForFunction(() => {
        const el = document.querySelector('.composer textarea');
        return document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd) === 'All 42 tests passed.';
      });
      assert.ok((await input.inputValue()).endsWith(draft));
      await input.fill('Please review these two files together.');
      await summary.tap();
      await details.waitFor();
    }
    uploadFail = false;
    let finishUpload;
    holdUpload = new Promise(resolve => { finishUpload = resolve; });
    await retryFile.click();
    await page.locator('.upload-progress').waitFor({ state: 'attached' });
    // The local preview must work before an upload gets an attachment id.
    const previewFile = page.getByRole('button', { name: 'Preview notes.txt' });
    const filePreview = page.getByRole('dialog', { name: 'File preview' });
    await previewFile.click();
    assert.equal(await filePreview.locator('pre').textContent(), 'notes.txt');
    assert.equal(await filePreview.getByRole('link').count(), 0);
    await captureUpload('local-text');
    await page.keyboard.press('Escape');
    await filePreview.waitFor({ state: 'detached' });
    if (name === 'phone') {
      await details.getByRole('button', { name: 'Close reply details' }).tap();
      await page.setViewportSize({ width, height });
      // A held upload is still at zero percent, so its bar has no width.
      await page.locator('.extras-inline .upload-progress').waitFor({ state: 'attached' });
      await page.locator('.extras-inline .upload-item').last().waitFor();
    }
    const switchTo = async title => {
      await page.getByRole('button', { name: 'Thread options' }).click();
      await page.getByRole('button', { name: 'Switch threads' }).click();
      await page.getByRole('dialog', { name: 'Switch threads' }).getByText(title, { exact: true }).click();
      await page.locator('.thread-heading').filter({ hasText: title }).waitFor();
    };
    await switchTo('Design review');
    assert.equal(await page.locator('.upload-item').count(), 0, 'files leaked to another conversation');
    finishUpload();
    await switchTo('Search ranking');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    assert.deepEqual(await page.locator('.upload-name').allTextContents(), ['icon-192.png', 'notes.txt']);
    await page.locator('.upload-preview img').evaluate(el => el.decode());
    assert.equal(await input.inputValue(), 'Please review these two files together.');
    await captureUpload('restored-files');
    await page.getByRole('button', { name: 'Preview icon-192.png' }).click();
    const localImage = page.getByRole('dialog', { name: 'Image viewer' });
    const displayed = localImage.locator('.viewer-slide img');
    await displayed.evaluate(el => el.decode());
    assert.ok((await displayed.getAttribute('src')).startsWith('blob:'));
    await localImage.getByRole('button', { name: 'Zoom in' }).click();
    await captureUpload('local-image');
    await page.keyboard.press('Escape');
    await localImage.waitFor({ state: 'detached' });
    assert.equal(await input.inputValue(), 'Please review these two files together.');
    await send.click();
    await page.locator('.upload-item').first().waitFor({ state: 'detached' });
    assert.deepEqual(sent.at(-1).attachments, ['file4', 'file5']);
    assert.equal(uploads, 5, 'the first file should not be uploaded twice');
    // Inspect the draft before the server responds. Mixed files keep
    // their order, and finishing the upload must not restart a comparison.
    let completeImages;
    holdUpload = new Promise(resolve => { completeImages = resolve; });
    const draftFiles = page.locator('.composer input[type=file]');
    await draftFiles.setInputFiles(path.join(root, 'web/public/icons/icon-192.png'));
    await add('details.txt');
    await draftFiles.setInputFiles(path.join(root, 'web/public/icons/icon-512.png'));
    await page.locator('.upload-preview img').last().evaluate(el => el.decode());
    await page.getByRole('button', {name:'Preview icon-512.png'}).click();
    assert.equal(await localImage.locator('.viewer-count').innerText(), '2 / 2');
    await page.keyboard.press('ArrowLeft');
    await localImage.locator('.viewer-title').getByText('icon-192.png').waitFor();
    await localImage.getByRole('button', {name:'Compare images'}).click();
    const comparison = localImage.locator('.image-comparison');
    await comparison.waitFor();
    completeImages();
    await page.locator('.upload-progress').first().waitFor({ state:'detached' });
    assert.ok(await comparison.isVisible());
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await localImage.waitFor({ state:'detached' });
    for (const file of ['icon-192.png', 'details.txt', 'icon-512.png']) {
      await page.getByRole('button', {name:'Remove ' + file}).click();
    }
    assert.equal(uploads, 8, 'comparing images does not re-upload files');
    // Removing a pending file cancels the request. A late completion
    // must not bring it back, even after returning to the same thread.
    let releaseDiscard;
    holdUpload = new Promise(resolve => { releaseDiscard = resolve; });
    await add('discard.txt');
    await page.getByRole('button', { name: 'Remove discard.txt' }).click();
    releaseDiscard();
    await switchTo('Design review');
    await switchTo('Search ranking');
    assert.equal(await page.locator('.upload-item').count(), 0);
    // Leaving and coming back before the acknowledgement must not allow
    // a second submission or reset a deliberate recipient choice.
    let finishSend;
    holdSend = new Promise(resolve => { finishSend = resolve; });
    await page.locator('.route-pip').click();
    await page.getByRole('menuitemradio', { name: /^eagent/ }).click();
    await input.fill('Send the report to the host only.');
    await send.click();
    await switchTo('Design review');
    assert.equal(await input.inputValue(), '');
    await switchTo('Search ranking');
    await page.getByText('Sending to eagent…').waitFor();
    assert.ok(await send.isDisabled());
    assert.match(await page.locator('.route-pip').innerText(), /eagent/);
    await input.press('Control+Enter');
    assert.equal(sent.length, 11);
    await captureUpload('pending-send');
    finishSend();
    await page.locator('#message-sent11').waitFor();
    assert.equal(await input.inputValue(), '');
    assert.ok(await send.isDisabled());

    // A failed send remains retryable in its own conversation. The
    // second request reuses the first idempotency key.
    fail = true;
    await tapReply('c');
    await input.fill('Can we check this on the tablet too?');
    await send.click();
    await retry.waitFor();
    await switchTo('Design review');
    assert.equal(await retry.count(), 0);
    await input.fill('Use a larger headline.');
    await back.click();
    await failedDraft.waitFor();
    assert.equal(await failedDraft.locator('.draft-tag').innerText(), 'Send failed');
    assert.equal(await failedDraft.locator('.foot-text').innerText(), 'Can we check this on the tablet too?');
    const unsent = page.locator('.thread-row[href="/t/design"] .thread-draft');
    assert.equal(await unsent.locator('.foot-text').innerText(), 'Use a larger headline.');
    assert.ok(await unsent.evaluate(el => el.offsetHeight < 30), 'draft preview should fit one line');
    await captureUpload('inbox-failed-send');
    await drafts.click();
    await draftList.waitFor();
    const first = draftList.getByRole('link').first();
    assert.equal(await first.getAttribute('href'), '/t/work', 'failures should appear first');
    assert.match(await first.innerText(), /Send failed/);
    await captureUpload('drafts-review');
    await first.click();
    await retry.waitFor();
    await quote.waitFor();
    await captureUpload('retry-send');
    fail = false;
    holdSend = new Promise(resolve => { finishSend = resolve; });
    await retry.click();
    await switchTo('Design review');
    await switchTo('Search ranking');
    await remove.click();
    await input.fill('A new follow-up');
    finishSend();
    await page.locator('#message-sent13').waitFor();
    assert.equal(sent[11].client_key, sent[12].client_key);
    assert.equal(sent[12].meta['finalechat.reply_to'], 'c');
    assert.equal(await input.inputValue(), 'A new follow-up');

    // Failure after the next edit. Retry only the original contents,
    // leaving the newer text and file available as a separate draft.
    fail = true;
    holdSend = new Promise(resolve => { finishSend = resolve; });
    const original = 'Please compare the new ranking against last week’s results.';
    await input.fill(original);
    await add('baseline.csv');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    await options.click();
    await sheet.getByRole('button', { name: /^Send after this turn/ }).click();
    await page.getByText(/Sending to Claude/).waitFor();
    const newer = 'And here are the results for multilingual search.';
    await input.fill(newer);
    await add('multilingual.csv');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    finishSend();
    await review.waitFor();
    await captureUpload('retry-edited');
    await review.click();
    await retryOriginal.waitFor();
    assert.equal(await failed.locator('.delivery-preview p').innerText(), original);
    assert.deepEqual(await failed.locator('.delivery-preview bdi').allTextContents(), ['baseline.csv']);
    assert.match(await failed.locator('.failed-recipient').innerText(), /After this turn/);
    await captureUpload('retry-review');
    fail = false;
    await retryOriginal.click();
    await page.locator('#message-sent15').waitFor();
    assert.deepEqual(sent[14], sent[13]);
    assert.equal(await input.inputValue(), newer);
    assert.deepEqual(await page.locator('.upload-name').allTextContents(), ['multilingual.csv']);
    await captureUpload('retry-recovered');

    // Even reselecting the same file name doesn't revive an old ID.
    fail = true;
    await send.click();
    await retry.waitFor();
    await page.getByRole('button', { name: 'Remove multilingual.csv' }).click();
    await add('multilingual.csv');
    await page.locator('.upload-progress').waitFor({ state: 'detached' });
    await review.click();
    await failed.getByText(/no longer attached/).waitFor();
    assert.equal(await retryOriginal.count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Dismiss send error' }).click();
    assert.equal(await input.inputValue(), newer);
    assert.equal(sent.length, 16);
    if (name === 'phone') {
      fail = false;
      const bell = page.locator('.relay-bell');
      await bell.tap();
      await page.locator('#message-sent17').waitFor();
      assert.equal(sent.at(-1).body, '/notify-done');
      await page.setViewportSize({ width: 320, height: 400 });
      const controls = page.locator('.short-controls .relay-badge');
      await controls.waitFor();
      assert.ok((await page.locator('.topbar').boundingBox()).height <= 58);
      assert.ok(await controls.evaluate(el => el.getBoundingClientRect().top >=
        document.querySelector('.thread-heading').getBoundingClientRect().bottom));
      await captureUpload('short-header');
      await controls.tap();
      const done = page.getByRole('dialog').getByRole('button', { name: /^Tell me when/ });
      await done.waitFor();
      assert.ok(await done.isDisabled(), 'a pending notification also disables the sheet action');
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 844, height: 390 });
      await bell.waitFor();
      assert.ok(await bell.isDisabled());
      await page.setViewportSize({ width, height });
      await page.locator('.thread-overview .relay-bell').waitFor();
      assert.ok(await bell.isDisabled());
      assert.equal(sent.length, 17);
      assert.equal(await input.inputValue(), newer);

      // Read an older exchange, start typing and receive another batch.
      // The count and Latest both fit without taking width from the draft.
      const rows = (start, count) => Array.from({ length: count }, (_, i) => ({
        ...messages[0], id: 'row' + (start + i), created_at: ago(80 - start - i),
      }));
      messages.splice(0, messages.length, ...rows(0, 40));
      await page.setViewportSize({ width: 320, height: 400 });
      await page.reload();
      await page.locator('#message-row39').waitFor();
      await input.fill('');
      await page.locator('#message-row15').evaluate(el => el.scrollIntoView({ block: 'start' }));
      const latest = page.getByRole('button', { name: 'Jump to latest' });
      await latest.waitFor();
      const before = await input.boundingBox();
      const stop = await page.locator('.stop-btn').boundingBox();
      const draft = 'Keep the previous ranking behind a flag.';
      await input.fill(draft);
      messages.push(...rows(40, 13));
      await page.evaluate(() => import('/src/lib/store.ts').then(s => s.refreshThread('work')));
      const firstNew = page.getByRole('button', { name: 'Read 13 new messages from the start' });
      await firstNew.waitFor();
      const after = await input.boundingBox();
      assert.equal(after.width, before.width);
      assert.equal(after.x, before.x);
      assert.deepEqual(await page.locator('.stop-btn').boundingBox(), stop);
      assert.ok(await input.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
      await captureUpload('reading-draft');
      await firstNew.tap();
      await page.locator('#message-row40:focus').waitFor();
      await latest.tap();
      await latest.waitFor({ state: 'detached' });
      assert.equal(await input.inputValue(), draft);
      assert.equal(sent.length, 17);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS composer quotes, delays, uploads, retries, recipients and saved drafts');
} finally {
  await browser.close();
  await server.close();
}
