#!/usr/bin/env node
// Exercise appearance choices across tabs, reloads and OS changes on a local fixture.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-appearance';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const context = await browser.newContext({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: 'light',
    });
    await context.addInitScript(() => {
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.connected = true; }
        close() {}
      };
    });
    const page = await context.newPage();
    const user = { id: 'u1', email: 'ada@example.com', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
    const config = { user, push_enabled: true, attachments_enabled: true };
    const sent = [];
    const now = new Date().toISOString();
    const thread = { id: 'work', title: 'Inbox redesign', agent: 'Codex', meta: {}, unread_count: 0, pending_questions: 0,
      last_activity_at: now, last_read_at: now, created_at: now };
    // Even at the smallest type, leave more than a tablet viewport
    // after m28 so the reading position can be tested away from Latest.
    const total = 72;
    const messages = Array.from({ length: total }, (_, i) => ({
      id: 'm'+i, thread_id: 'work', sender: i % 2 ? 'agent' : 'user', origin: i % 2 ? 'token' : 'session',
      body: [
        'Can we jump directly to the chapter about notifications?',
        'The chapter list now shows a title and a start time for each section.',
        'Will the video start playing when I pick a chapter?',
        'Yes. You can also press **Space** to pause and resume.',
      ][i % 4], format: 'markdown', meta: {}, attachments: [], created_at: new Date(Date.now() - (total - i) * 120000).toISOString(),
    }));
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (req.method() === 'POST' && url.pathname === '/api/v1/threads/work/messages') {
        const { body } = req.postDataJSON();
        sent.push(body);
        return route.fulfill({ status: 201, json: { created: true, thread, message: {
          id: 'sent' + sent.length, thread_id: 'work', body, format: 'text', sender: 'user', origin: 'session',
          importance: 'normal', attachments: [], meta: {}, created_at: new Date().toISOString(),
        } } });
      }
      assert.equal(req.method(), 'GET');
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = value => route.fulfill({ json: value });
      if (p === '/auth/status') return json({ ...config, authenticated: true, signup: 'open' });
      if (p === '/me') return json({ ...config, counts: { pending_questions: 0, unread_threads: 0 } });
      if (p === '/threads/work') return json({ thread });
      if (p === '/threads/work/messages') return json({ messages: url.searchParams.has('after') ? [] : messages, has_more: false });
      if (p === '/threads/work/artifacts') return json({ artifacts: [] });
      return json({ threads: [], questions: [], sessions: [], connectors: [], subscriptions: [], tokens: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const other = await context.newPage();
    for (const tab of [page, other]) {
      tab.setDefaultTimeout(6000);
      tab.on('pageerror', e => errors.push(e.message));
    }
    const radio = choice => page.getByRole('radio', { name: choice, exact: true });
    const check = async (tab, theme) => {
      const bg = theme === 'light' ? 'rgb(244, 243, 240)' : 'rgb(17, 17, 20)';
      await tab.waitForFunction(({ theme, bg }) => {
        const root = getComputedStyle(document.documentElement);
        const toolbar = document.querySelectorAll('meta[name="theme-color"]');
        return getComputedStyle(document.body).backgroundColor === bg && root.colorScheme === theme && toolbar.length &&
          Array.from(toolbar).every(el => el.content === root.getPropertyValue('--bg').trim());
      }, { theme, bg });
    };

    await page.goto(base + '/settings');
    await radio('System').waitFor({ state: 'attached' });
    assert.ok(await radio('System').isChecked());
    await check(page, 'light');
    await capture('system');
    await page.emulateMedia({ colorScheme: 'dark' });
    await check(page, 'dark');
    await other.goto(base);
    await other.locator('.inbox').waitFor();
    await check(other, 'light');
    await page.getByText('Dark', { exact: true }).click();
    await check(other, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await check(page, 'dark');
    await page.reload();
    await radio('Dark').waitFor({ state: 'attached' });
    assert.ok(await radio('Dark').isChecked());
    await check(page, 'dark');
    await capture('dark');
    await radio('Dark').focus();
    await page.keyboard.press('ArrowLeft');
    assert.ok(await radio('Light').isChecked());
    await check(other, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await check(page, 'light');
    await capture('light');
    const choose = color => page.locator(`label[data-accent="${color}"]`).click();
    const accent = (tab, color) => tab.waitForFunction(value => document.documentElement.dataset.accent === value, color);
    await radio('Violet').press('ArrowRight');
    await accent(other, 'Blue');
    const colors = ['Violet', 'Blue', 'Teal', 'Rose', 'Orange', 'Slate'];
    for (const scheme of ['Light', 'Dark']) {
      await page.getByText(scheme, { exact: true }).click();
      const seen = new Set();
      for (const color of colors) {
        await choose(color);
        await accent(other, color);
        assert.ok(await radio(color).isChecked());
        const palette = await page.evaluate(() => {
          const root = getComputedStyle(document.documentElement);
          const value = key => root.getPropertyValue('--' + key).trim();
          const luminance = key => {
            const [r, g, b] = value(key).slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
              .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const contrast = (a, b) => {
            const x = luminance(a), y = luminance(b);
            return (Math.max(x,y) + 0.05) / (Math.min(x,y) + 0.05);
          };
          return {
            color: value('accent'),
            ratios: ['bg', 'surface', 'surface-2', 'accent-text'].map(k => contrast('accent', k))
              .concat(contrast('bubble-user', 'bubble-user-text')),
            previews: [...document.querySelectorAll('.preview-sent')].map(el => getComputedStyle(el).backgroundColor),
          };
        });
        seen.add(palette.color);
        assert.ok(palette.ratios.every(n => n >= 4.5), JSON.stringify({ scheme, color, palette }));
        assert.equal(new Set(palette.previews).size, 1);
        if (scheme === 'Light' && color === 'Teal') await capture('teal');
        if (scheme === 'Dark' && color === 'Rose') await capture('rose');
      }
      assert.equal(seen.size, colors.length);
    }
    await page.reload();
    assert.ok(await radio('Slate').isChecked());
    await choose('Teal');
    await page.getByText('Light', { exact: true }).click();
    for (const w of [320, 375, 760, width]) {
      await page.setViewportSize({ width: w, height });
      assert.ok(await page.locator('.theme-choices').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.children].every(label => label.scrollWidth <= label.clientWidth + 1 && label.clientHeight >= 44)));
      assert.ok(await page.locator('.accent-picker').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.querySelectorAll('label')].every(b => b.clientWidth >= 44 && b.clientHeight >= 44)));
      assert.ok(await page.locator('.chat-size-picker').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.querySelectorAll('label')].every(b => b.clientWidth >= 44 && b.clientHeight >= 44)));
      assert.ok(await page.locator('.inbox-density').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.querySelectorAll('label')].every(b => b.clientWidth >= 44 && b.clientHeight >= 44)));
      assert.ok(await page.locator('.chat-layout').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        [...el.querySelectorAll('label')].every(b => b.clientWidth >= 44 && b.clientHeight >= 44)));
      if (w === 320 && name === 'phone') await capture('small-accent');
    }
    assert.ok(await radio('Detailed').isChecked());
    await other.goto(base + '/settings');
    const rowChoice = label => other.getByRole('radio', { name: label, checked: true }).waitFor({ state: 'attached' });
    await rowChoice('Detailed');
    await page.getByText('Compact', { exact: true }).click();
    await rowChoice('Compact');
    await capture('compact');
    await page.reload();
    assert.ok(await radio('Compact').isChecked());
    await radio('Compact').press('ArrowLeft');
    await rowChoice('Detailed');
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.inboxDensity')), null);
    assert.ok(await radio('Default').isChecked());
    if (name === 'phone') await other.setViewportSize({ width: 320, height: 680 });
    await other.goto(base + '/t/work');
    const draft = other.locator('.composer textarea');
    // The message row is the reading anchor. Its bubble is vertically
    // centered beside a fixed tap target, and moves inside the row.
    const sample = other.locator('#message-m28');
    const chooseSize = name => page.locator('.chat-sizes label').filter({ has: radio(name) }).click();
    const checkSize = async pixels => {
      await other.waitForFunction(pixels => {
        const el = document.querySelector('#message-m28 .bubble');
        return el && getComputedStyle(el).fontSize === pixels + 'px';
      }, pixels);
      await other.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await draft.evaluate(el => getComputedStyle(el).fontSize), Math.max(16, pixels) + 'px');
      assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    const threadShot = async label => {
      const file = path.join(shots, name + '-text-' + label + '.png');
      await other.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const position = () => sample.evaluate(el =>
      el.getBoundingClientRect().top - document.querySelector('.thread-page .topbar').getBoundingClientRect().bottom);
    const latest = () => other.waitForFunction(() =>
      document.scrollingElement.scrollHeight - scrollY - innerHeight < 3);
    await checkSize(15.5);
    await draft.fill('Please keep the chapter titles visible.');
    await latest();
    const initialHeight = (await draft.boundingBox()).height;
    await threadShot('default');
    assert.ok(await radio('Bubbles').isChecked());
    await page.getByText('Transcript', { exact: true }).click();
    const transcript = other.locator('.messages.transcript');
    await transcript.waitFor();
    await checkSize(15.5);
    await latest();
    const last = other.locator('#message-m71');
    const byline = last.getByRole('button', { name: 'More message actions' });
    assert.equal(await byline.locator('bdi').innerText(), 'Codex');
    assert.equal(await byline.evaluate(el => getComputedStyle(el).opacity), '1');
    assert.ok((await byline.boundingBox()).height >= (name === 'desktop' ? 30 : 44));
    await threadShot('transcript');
    await byline.click();
    await other.getByRole('button', { name: 'Reply to message' }).waitFor();
    await other.keyboard.press('Escape');
    await other.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await draft.inputValue(), 'Please keep the chapter titles visible.');
    await chooseSize('Extra large');
    await checkSize(21);
    await latest();
    assert.equal(await draft.inputValue(), 'Please keep the chapter titles visible.');
    assert.ok((await draft.boundingBox()).height > initialHeight);
    await threadShot('largest');
    await capture('size');
    await page.reload();
    assert.ok(await radio('Extra large').isChecked());
    assert.ok(await radio('Transcript').isChecked());
    await sample.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await other.getByRole('button', { name: 'Jump to latest' }).waitFor();
    const before = await position();
    await radio('Transcript').press('ArrowLeft');
    await transcript.waitFor({ state: 'detached' });
    await checkSize(21);
    assert.ok(Math.abs(await position() - before) < 3, 'layout change lost the current message');
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.chatLayout')), null);
    await radio('Extra large').press('ArrowLeft');
    await checkSize(18);
    assert.ok(Math.abs(await position() - before) < 3, 'size change lost the current message');
    await threadShot('large');
    await chooseSize('Small');
    await checkSize(14);
    assert.ok(Math.abs(await position() - before) < 3, 'size change lost the current message');
    await chooseSize('Default');
    await checkSize(15.5);
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.chatSize')), null);

    // Adjust the conversation directly while reading an earlier page.
    // The normal title bar returns to the same height and keyboard target.
    const options = other.getByRole('button', { name: 'Thread options' });
    const heading = other.locator('.thread-page .topbar');
    const original = await position();
    const heightBefore = (await heading.boundingBox()).height;
    await options.click();
    await other.getByRole('button', { name: 'Text size and layout' }).click();
    const bar = other.getByRole('group', { name: 'Text size and layout on this device' });
    await bar.waitFor();
    assert.equal((await heading.boundingBox()).height, heightBefore);
    assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth));
    await other.waitForFunction(() => document.activeElement?.matches('.reading-controls input:checked'));
    await other.keyboard.press('ArrowRight');
    await transcript.waitFor();
    await page.getByRole('radio', { name: 'Transcript', checked: true }).waitFor({ state: 'attached' });
    await bar.getByRole('button', { name: 'Larger text' }).click();
    await checkSize(18);
    assert.ok(Math.abs(await position() - original) < 3, 'reading controls moved the current message');
    await threadShot('controls');
    const reset = bar.getByRole('button', { name: 'Reset text size' });
    if (await reset.isVisible()) await reset.click();
    else await bar.getByRole('button', { name: 'Smaller text' }).click();
    await checkSize(15.5);
    await bar.getByText('Bubbles', { exact: true }).click();
    await transcript.waitFor({ state: 'detached' });
    const done = bar.getByRole('button', { name: 'Done' });
    if (name === 'desktop') await done.press('Escape');
    else await done.click();
    await bar.waitFor({ state: 'detached' });
    assert.ok(await options.evaluate(el => el === document.activeElement));
    assert.equal((await heading.boundingBox()).height, heightBefore);
    assert.ok(Math.abs(await position() - original) < 3);
    assert.equal(await draft.inputValue(), 'Please keep the chapter titles visible.');
    await draft.fill('');
    await other.goto(base);
    await choose('Violet');
    await accent(other, 'Violet');
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.accent')), null);
    await page.getByText('System', { exact: true }).click();
    await check(page, 'dark');
    await check(other, 'light');
    assert.equal(await page.evaluate(() => localStorage.getItem('fc.appearance')), null);
    // Browsers can expose localStorage but deny writes. Keep the choice
    // in memory and explain that it won't persist.
    await page.evaluate(() => {
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'fc.appearance' || key === 'fc.accent' || key === 'fc.chatSize' || key === 'fc.inboxDensity') throw new DOMException('Storage disabled', 'QuotaExceededError');
        return save.call(this, key, value);
      };
    });
    await page.getByText('Compact', { exact: true }).click();
    await page.getByText(/Inbox rows changed for this tab only/).waitFor();
    assert.ok(await radio('Compact').isChecked());
    await chooseSize('Large');
    await page.getByText(/Chat text changed for this tab only/).waitFor();
    assert.ok(await radio('Large').isChecked());
    await page.getByText('Light', { exact: true }).click();
    await check(page, 'light');
    await page.getByText(/Appearance changed for this tab only/).waitFor();
    await choose('Teal');
    await page.getByText(/Accent changed for this tab only/).waitFor();
    await accent(page, 'Teal');
    await accent(other, 'Violet');
    await page.reload();
    await check(page, 'dark');
    assert.ok(await radio('Violet').isChecked());
    assert.ok(await radio('System').isChecked());
    assert.ok(await radio('Detailed').isChecked());
    // The device default remains in effect until explicitly changed.
    // Use a separate conversation tab with an unsent reply.
    const enter = page.getByRole('switch', { name: 'Enter sends replies' });
    const defaultSend = await page.evaluate(() => !matchMedia('(pointer: coarse)').matches);
    assert.equal(await enter.isChecked(), defaultSend);
    await other.goto(base + '/t/work');
    const input = other.locator('.composer textarea');
    const mode = send => other.waitForFunction(send =>
      document.querySelector('.composer textarea')?.getAttribute('enterkeyhint') === (send ? 'send' : 'enter'), send);
    await mode(defaultSend);
    if (name === 'phone') {
      await other.setViewportSize({ width: 320, height: 680 });
      await other.waitForFunction(() => document.querySelector('.composer textarea').offsetHeight < 48);
      await other.screenshot({ path: path.join(shots, 'phone-empty.png') });
    }
    await input.fill('First line');
    await enter.click();
    await mode(!defaultSend);
    await page.reload();
    assert.equal(await enter.isChecked(), !defaultSend);
    await enter.scrollIntoViewIfNeeded();
    await capture('keyboard');
    if (!defaultSend) await enter.click();
    await mode(false);
    await input.press('Enter');
    await input.pressSequentially('Second line');
    assert.equal(await input.inputValue(), 'First line\nSecond line');
    assert.equal(sent.length, 0);
    await input.press('Control+Enter');
    await other.locator('#message-sent1').waitFor();
    await enter.click();
    await mode(true);
    await input.fill('One');
    await input.press('Shift+Enter');
    await input.pressSequentially('Two');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    assert.equal(sent.length, 1);
    await input.press('Enter');
    await other.locator('#message-sent2').waitFor();
    assert.deepEqual(sent, ['First line\nSecond line', 'One\nTwo']);
    await page.evaluate(() => {
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('fc.reply.enter.')) throw new DOMException('Storage disabled', 'QuotaExceededError');
        return save.call(this, key, value);
      };
    });
    await enter.click();
    await page.getByText(/Keyboard setting changed for this tab only/).waitFor();
    assert.equal(await enter.isChecked(), false);
    await mode(true);
    await page.reload();
    assert.ok(await enter.isChecked());
    if (defaultSend) await enter.click();
    await mode(!defaultSend);
    await other.close();
    // Reassign the mock account and tear down the context only after
    // each tab's initial inbox fetch has finished and the stream opened.
    await page.waitForFunction(() => window.connected);
    user.id = 'u2';
    await page.reload();
    await page.waitForFunction(() => window.connected);
    assert.equal(await enter.isChecked(), defaultSend);
    user.id = 'u1';
    await page.reload();
    await page.waitForFunction(() => window.connected);
    assert.equal(await enter.isChecked(), !defaultSend);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS theme, chat layout, chat sizes, reading position, keyboard, system, persistence, toolbar, cross-tab and widths');
} finally {
  await browser.close();
  await server.close();
}
