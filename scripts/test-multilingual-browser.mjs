#!/usr/bin/env node
// Exercise mixed-direction conversation text and Unicode length limits.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-multilingual';
const now = new Date().toISOString();
const original = {
  id: 'thread', title: 'مراجعة واجهة التطبيق', agent: 'Codex',
  description: 'اكتملت مراجعة الألوان وتبقى مراجعة النصوص على الهاتف.', meta: {},
  unread_count: 0, pending_questions: 0, created_at: now, last_activity_at: now, last_read_at: now,
};
const account = { id: 'demo', display_name: 'Sam', settings: { remote_mode: false, notify_all_messages: false } };
const messages = [
  'هل يمكنك مراجعة صفحة الإعدادات على الهاتف؟',
  '> هل يمكنك مراجعة الإعدادات؟\n\nتعمل الواجهة الآن على الشاشات الصغيرة. راجعت ثلاثة أمور:\n\n- ترتيب العناوين\n- ظهور زر الحفظ\n- عرض الصور\n\n```css\n.card { display: grid; }\n```\n\nThe CSS passes all checks.',
  'תודה! אפשר לבדוק גם את התצוגה בטאבלט?',
].map((body, index) => ({
  id: 'm' + index, thread_id: 'thread', created_at: now, body, format: index === 1 ? 'markdown' : 'text', sender: index ? 'agent' : 'user',
  origin: index ? 'token' : 'session', importance: 'normal', meta: {}, attachments: [],
}));
try {
  for (const [name, width, height] of [['narrow', 320, 645], ['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block', colorScheme: engine === 'webkit' ? 'dark' : 'light' });
    page.setDefaultTimeout(6000);
    page.on('console', msg => {
      // WebKit ignores Chromium's virtual keyboard viewport hint.
      if (msg.text().includes('Viewport argument key "interactive-widget"')) return;
      if (msg.type() === 'error' && !msg.text().includes('503')) errors.push(msg.text());
    });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value; } } });
      window.EventSource = class extends EventTarget {
        constructor() { super(); window.stream = this; }
        close() {}
      };
    });
    let thread = { ...original };
    const writes = [];
    await page.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const json = (data, status = 200) => route.fulfill({ json: data, status });
      const p = url.pathname.slice('/api/v1'.length);
      if (p === '/auth/status') return json({ authenticated: true, user: account, attachments_enabled: true });
      if (p === '/me') return json({ user: account, counts: {}, attachments_enabled: true });
      if (p === '/threads') return json({ threads: [thread] });
      if (p === '/threads/thread' && req.method() === 'PATCH') {
        const patch = req.postDataJSON();
        writes.push(patch);
        thread = { ...thread, ...patch };
        if ('title' in patch) thread.title_pinned = !!patch.title;
        if ('description' in patch) thread.description_pinned = !!patch.description;
        return json({ thread });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/threads/thread') return json({ thread });
      if (p === '/threads/thread/messages') return json({ messages, has_more: false });
      return json({ questions: [], sessions: [], connectors: [], resources: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/t/thread');
    await page.locator('#message-m0').waitFor();
    const reply = page.getByRole('textbox', { name: 'Message', exact: true });
    await reply.fill('نعم، سأراجعها الآن.');
    await capture('conversation');
    const direction = (locator) => locator.evaluate(el => getComputedStyle(el).direction);
    for (const selector of ['.thread-heading span', '.thread-overview-summary-text', '#message-m0 .body', '#message-m1 blockquote', '#message-m1 .body > p:first-of-type', '#message-m1 ul', '#message-m2 .body']) {
      assert.equal(await direction(page.locator(selector)), 'rtl', selector);
    }
    for (const selector of ['#message-m1 .code-block', '#message-m1 pre', '#message-m1 .body > p:last-child']) {
      assert.equal(await direction(page.locator(selector)), 'ltr', selector);
    }
    assert.equal(await page.locator('.code-lang').textContent(), 'css');
    assert.equal(await direction(reply), 'rtl');
    await reply.fill('Done.');
    assert.equal(await direction(reply), 'ltr');
    await page.getByRole('button', { name: 'Rename thread', exact: true }).click();
    const title = page.locator('#rename');
    const summary = page.locator('#rename-desc');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    assert.equal(await direction(title), 'rtl');
    assert.equal(await direction(summary), 'rtl');
    const fullTitle = '🌊'.repeat(300);
    const fullSummary = '世'.repeat(1999) + '🌸';
    await title.fill(fullTitle + 'x');
    assert.equal(await title.inputValue(), fullTitle + 'x', 'keep paste intact');
    assert.equal(await save.isDisabled(), true);
    await title.press('Control+Enter');
    assert.equal(writes.length, 0);
    await title.fill(fullTitle);
    await summary.fill(fullSummary + 'x');
    assert.equal(await save.isDisabled(), true);
    assert.equal(await summary.getAttribute('aria-invalid'), 'true');
    await capture('limit');
    await summary.fill(fullSummary);
    await save.click();
    await title.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [{ title: fullTitle, description: fullSummary }]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS multilingual threads');
} finally {
  await browser.close();
  await server.close();
}
