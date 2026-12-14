#!/usr/bin/env node
// Exercise thread details and editing against simulated concurrent agent updates.
// Uses the same separate Playwright installation as test-inbox-browser.mjs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-thread-details';
const now = new Date().toISOString();
const original = {
  id: 'thread', external_id: 'eagent:1794096000123', title: 'Homepage redesign and accessibility review', agent: 'Codex',
  description: 'Comparing the new mobile layout with the desktop experience. The first pass is ready for review, with keyboard navigation and three new theme options.',
  meta: { host: 'studio.local', cwd: '/home/sam/projects/design/worktrees/homepage/web', project: '/home/sam/projects/design',
    branch: 'feature/mobile-navigation', model: 'openai/gpt-5', tokens: 36214, cost_usd: 1.42 },
  unread_count: 0, pending_questions: 0, created_at: now, last_activity_at: now, last_read_at: now,
};
const account = { id: 'demo', display_name: 'Sam', settings: { remote_mode: false, notify_all_messages: false } };
const messages = ['Can I see the three layouts together?', 'The phone, tablet and desktop previews are ready. I also checked the navigation with the keyboard.'].map((body, index) => ({
  id: 'm' + index, thread_id: 'thread', created_at: now, body, format: 'text', sender: index ? 'agent' : 'user',
  origin: index ? 'token' : 'session', importance: 'normal', meta: {}, attachments: [],
}));
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(6000);
    page.on('console', msg => {
      // WebKit ignores Chromium's virtual keyboard viewport hint.
      if (msg.text().includes('Viewport argument key "interactive-widget"')) return;
      if (msg.type() === 'error' && !msg.text().includes('503')) errors.push(msg.text());
    });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { if (window.denyCopy) throw Error('No clipboard'); window.copied = value; } } });
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    let fail = false;
    let hasOlder = true;
    let thread = { ...original, muted: true, starred: true };
    const writes = [];
    let release;
    const update = async patch => {
      thread = { ...thread, ...patch };
      await page.evaluate(thread => window.stream.dispatchEvent(new MessageEvent('thread.updated', {
        data: JSON.stringify({ thread, at: new Date().toISOString() }),
      })), thread);
    };
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      const p = url.pathname.slice('/api/v1'.length);
      if (p === '/auth/status') return json({ authenticated: true, user: account, attachments_enabled: true });
      if (p === '/me') return json({ user: account, counts: {}, attachments_enabled: true });
      if (p === '/threads/thread/artifacts') return json({ artifacts: [
        { id: 'archive', key: 'session', thread_id: thread.id, title: 'Review', current_revision_id: 'revision' },
      ] });
      if (p === '/live-sessions') return json({ sessions: [{ thread_id: thread.id, resource_id: 'session', label: 'Codex' }] });
      if (p === '/threads') return json({ threads: [thread] });
      if (p === '/threads/thread' && req.method() === 'PATCH') {
        const patch = req.postDataJSON();
        writes.push(patch);
        if (release) await release;
        if (fail) return json({ error: { message: 'Could not save. Please try again.' } }, 503);
        thread = { ...thread, ...patch };
        if ('title' in patch) thread.title_pinned = !!patch.title;
        if ('description' in patch) thread.description_pinned = !!patch.description;
        return json({ thread });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/threads/thread') return json({ thread });
      if (p === '/threads/thread/messages') return json({ messages, has_more: hasOlder });
      return json({ questions: [], sessions: [], connectors: [], resources: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/t/thread');
    await page.locator('#message-m0').waitFor();
    await page.getByRole('button', { name: 'Session explorer' }).waitFor();
    const header = page.locator('.topbar-inner');
    await header.locator('.session-mark').waitFor();
    assert.equal(await header.locator('.thread-project').innerText(), 'design');
    assert.ok((await page.locator('.meta-chip').allTextContents()).some(pair => pair.includes('web')));
    await capture('header');
    const files = page.locator('.topbar').getByRole('button', { name: 'Files and images' });
    const crowded = async () => {
      assert.equal(await files.count(), 1, 'one visible gallery shortcut alongside the archive');
      assert.ok(await page.locator('.topbar').evaluate(el => el.offsetHeight <= 100), 'summary and metadata share one row');
      assert.ok(await files.evaluate(el => {
        const b = el.getBoundingClientRect();
        return b.left >= 0 && b.right <= innerWidth && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      }), 'the gallery stays reachable at the edge');
      assert.ok(await header.evaluate(el => {
        const box = el.getBoundingClientRect();
        const title = el.querySelector('.thread-heading');
        return box.height === 56 && el.scrollWidth <= el.clientWidth && title.clientHeight >= 44 &&
          [...el.querySelectorAll('button')].every(node => {
            const b = node.getBoundingClientRect();
            return !b.width || (b.top >= box.top && b.bottom <= box.bottom && b.left >= box.left && b.right <= box.right);
          });
      }), 'all controls stay in one row');
    };
    await crowded();
    if (name === 'phone') {
      for (const [w, h] of [[320, 640], [360, 800], [430, 900], [680, 320], [width, height]]) {
        await page.setViewportSize({width: w, height: h});
        await crowded();
        const nameBox = await header.locator('.thread-heading-name').boundingBox();
        if (w <= 390) assert.ok(nameBox.height > 30 && nameBox.width > 75, 'long title has two lines');
        if (w !== width) await capture('header-' + w);
      }
    }
    const details = page.getByRole('dialog', { name: 'Thread details' });
    const detail = name => details.getByRole('button', { name, exact: true });
    const titleButton = page.getByTitle('Thread details', { exact: true });
    const noOverflow = async el => assert.ok(await el.evaluate(n => n.scrollWidth <= n.clientWidth + 1), 'horizontal overflow');
    await header.locator('.thread-byline').click();
    await details.waitFor();
    await noOverflow(details);
    await capture('details');
    await details.getByRole('heading', { name: original.title }).waitFor();
    await details.getByText(original.description).waitFor();
    const copySession = 'Copy eagent session ID';
    await detail(copySession).click();
    assert.equal(await page.evaluate(() => window.copied), '1794096000123');
    await detail('Copy project folder').click();
    assert.equal(await page.evaluate(() => window.copied), original.meta.project);
    await detail('Copy working folder').click();
    assert.equal(await page.evaluate(() => window.copied), original.meta.cwd);
    await detail('Copy thread link').click();
    assert.equal(await page.evaluate(() => window.copied), base + '/t/thread');
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'hidden' });

    const options = page.getByRole('dialog', { name:'Thread options' });
    const openMenu = () => page.getByRole('button', { name:'Thread options' }).click();
    const action = name => options.getByRole('button', {name, exact:true});
    await openMenu();
    await action(copySession).waitFor();
    await noOverflow(options);
    await capture('session-id');
    await action(copySession).click();
    assert.equal(await page.evaluate(() => window.copied), '1794096000123');
    await action('Copy thread id').click();
    assert.equal(await page.evaluate(() => window.copied), 'thread');
    await page.evaluate(() => { window.denyCopy = true; });
    await action(copySession).click();
    await page.waitForFunction(() => document.querySelector('.thread-manual-copy input')?.selectionEnd === 13);
    assert.equal(await options.getByRole('textbox').inputValue(), '1794096000123');
    await options.getByText('Clipboard unavailable. Copy this eagent session ID.').waitFor();
    await capture('session-id-manual');
    await page.evaluate(() => { window.denyCopy = false; });
    await action('Close options').click();
    await update({ external_id: 'other:1794096000123' });
    await openMenu();
    await action('Copy thread id').waitFor();
    assert.equal(await action(copySession).count(), 0);
    await action('Close options').click();

    const rename = page.getByRole('button', { name: 'Rename thread', exact: true });
    const panel = page.getByRole('dialog', { name: 'Rename thread' });
    const button = name => panel.getByRole('button', { name, exact: true });
    const title = panel.getByLabel('Thread title', { exact: true });
    const summary = panel.getByLabel('Summary', { exact: true });
    const save = button('Save');
    await rename.click();
    await panel.waitFor();
    await capture('edit');
    assert.ok(await save.isDisabled());
    await title.fill('Homepage review');
    await update({ description: 'The keyboard review passed.' });
    await page.locator('.topbar').getByText('The keyboard review passed.').waitFor();
    assert.equal(await summary.inputValue(), thread.description);
    await save.click();
    await panel.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [{ title: 'Homepage review' }]);

    // When the same field changes, keep the user's words and offer the new version.
    await rename.click();
    await summary.fill('Waiting on final review.');
    await update({ description: 'All three layouts passed.' });
    await button('Use latest').waitFor();
    await panel.getByText('All three layouts passed.').waitFor();
    assert.equal(await summary.inputValue(), 'Waiting on final review.');
    await capture('conflict');
    await button('Use latest').click();
    assert.equal(await summary.inputValue(), thread.description);
    assert.ok(await save.isDisabled());
    await button('Pin summary').click();
    await button('Undo').click();
    assert.ok(await save.isDisabled());
    await button('Pin summary').click();
    fail = true;
    await save.click();
    await panel.getByRole('alert').waitFor();
    assert.equal(await summary.inputValue(), thread.description);
    assert.ok(await save.isEnabled());
    fail = false;
    let finish;
    release = new Promise(resolve => { finish = resolve; });
    await save.click();
    await button('Saving…').waitFor();
    assert.ok(await title.isDisabled());
    await page.keyboard.press('Enter');
    finish();
    await panel.waitFor({ state: 'hidden' });
    assert.deepEqual(writes.slice(1), [{ description: thread.description }, { description: thread.description }]);

    await page.getByRole('button', { name: 'Expand thread summary' }).click();
    await detail('Edit details').click();
    await button('Clear summary').click();
    await summary.press('Control+Enter');
    await panel.waitFor({ state: 'hidden' });
    assert.deepEqual(writes[3], { description: '' });
    assert.equal(await rename.count(), 0);
    await page.locator('.meta-chip').first().click();
    await detail('Close thread details').click();
    // With only the project to show, let the messages take the extra
    // height unless Files still shares that row with Session explorer.
    await update({ title: 'Check CI', description: '', summary: '', meta: { project: '/src/finalechat' } });
    await header.getByText('finalechat', { exact: true }).waitFor();
    await crowded();
    if (name === 'phone') {
      for (const w of [320, 375, width]) {
        await page.setViewportSize({ width: w, height });
        await crowded();
        assert.ok((await header.locator('.thread-heading-name').boundingBox()).width >= 60);
        assert.equal(await header.getByRole('button', { name: 'Files and images' }).isVisible(), w >= 375);
        assert.ok(await header.locator('.thread-project bdi').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await capture('project-gallery-' + w);
      }
    }
    hasOlder = false;
    await page.reload();
    await page.locator('#message-m0').waitFor();
    await header.getByText('finalechat', { exact: true }).waitFor();
    await page.locator('.thread-overview').waitFor({ state: 'hidden' });
    assert.ok(await page.locator('.topbar').evaluate(el => el.offsetHeight <= 58));
    await capture('project');

    // A branch by itself used to cost an entire toolbar even on desktop.
    // Verify a live agent and account flags still leave a usable label.
    const branch = 'feature/marketplace';
    await update({ meta: { branch } });
    const field = header.locator('.byline-field');
    await field.getByText(branch).waitFor();
    assert.ok(await page.locator('.topbar').evaluate(el => el.offsetHeight <= 58));
    assert.ok((await field.boundingBox()).width >= 44);
    await noOverflow(page.locator('html'));
    const active = header.locator('.session-mark');
    const checkStatus = async () => assert.ok(await active.evaluate(el =>
      el.clientWidth === 6 || el.scrollWidth <= el.clientWidth + 1), 'show a dot or the entire session label');
    await checkStatus();
    await capture('branch');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height });
      const row = page.locator('.meta-chip').getByText(branch);
      await row.waitFor();
      assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await checkStatus();
      await noOverflow(page.locator('html'));
      await capture('branch-small');
      await page.setViewportSize({ width, height });
      await field.waitFor();
    }
    await field.click();
    await details.getByText(branch, { exact: true }).waitFor();
    await detail('Close thread details').click();
    await update({ meta: { branch, project: '/src/finalechat' } });
    await header.getByText('finalechat', { exact: true }).waitFor();
    if (name === 'desktop') {
      await field.getByText(branch).waitFor();
      assert.ok(await page.locator('.topbar').evaluate(el => el.offsetHeight <= 58));
    } else if (name === 'phone') {
      await page.locator('.meta-chip').getByText(branch).waitFor();
    }
    await capture('branch-project');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height: 568 });
      await update({ title: 'long'.repeat(73), description: 'Report '.repeat(200),
        meta: { ...original.meta, cwd: '/projects/' + 'long'.repeat(120), model: 'verylong'.repeat(30) } });
      await titleButton.click();
      await details.waitFor();
      await noOverflow(details);
      await noOverflow(page.locator('html'));
      await detail('Edit details').click();
      await noOverflow(panel);
      await page.setViewportSize({ width: 740, height: 320 });
      await noOverflow(panel);
      await button('Cancel').click();
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS thread details');
} finally {
  await browser.close();
  await server.close();
}
