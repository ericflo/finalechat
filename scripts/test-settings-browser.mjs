#!/usr/bin/env node
// Exercise Settings with isolated account, notification and connector fixtures.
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
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-settings';
await mkdir(shots, { recursive: true });
const build = 'main-20261213005544-133544671e06';
const stamp = {
  name: 'sample-build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'finalechat-version', content: encodeURIComponent(build) } }],
};
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react(), stamp], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block',
      colorScheme: engine === 'webkit' ? 'dark' : 'light',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));

    const user = { id: 'sample', email: 'ada@example.com', display_name: 'Ada', settings: { notify_all_messages: false, remote_mode: false } };
    const now = new Date().toISOString();
    const config = { user, push_enabled: true, attachments_enabled: true, version: build };
    let serverVersion = '';
    const grant = { key: 'project', scope: 'project', label: 'Trail journal', classes: ['preference'], operations: ['settings.apply'] };
    const desktop = { id: 'local', name: 'Codex · Workstation', state: 'active', online: true, last_seen_at: now, provider: 'codex', grants: [grant], requested_grants: [grant] };
    const request = { ...grant, operations: ['settings.apply', 'session.start'], classes: ['preference', 'cost', 'route'] };
    const laptop = { ...desktop, requested_grants: [request], id: 'laptop', name: 'Claude Code · Laptop', state: 'pending', provider: 'claude-code', online: false, expires_at: new Date(Date.now() + 3600_000).toISOString() };
    const resource = { id: 'project', label: 'Trail journal', scope: 'project', connector_id: desktop.id, descriptor: { actions: [] } };
    let connectors = [desktop, laptop];
    const writes = [];
    let settingsReads = 0;
    let failOnce = false;
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => {
        if (window.denyCopy) throw Error('No clipboard');
        window.copied = value;
      } } });
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(window, 'Notification', { value: { permission: 'default' } });
    });
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      assert.equal(url.origin, base);
      if (url.pathname === '/version') return route.fulfill({ status: serverVersion ? 200 : 503, json: { version: serverVersion } });
      if (!url.pathname.startsWith('/api/') && req.method() === 'GET') return route.continue();
      const p = url.pathname.slice('/api/v1'.length);
      const json = (value, status = 200) => route.fulfill({ status, json: value });
      if (p === '/connectors/laptop/approve' && req.method() === 'POST') {
        const { grants } = req.postDataJSON();
        writes.push({ path: p, grants });
        connectors = connectors.map(c => c.id === 'laptop' ? { ...laptop, state: 'active', grants } : c);
        return json({ connector: connectors.find(c => c.id === 'laptop') });
      }
      if (p === '/connectors/local' && req.method() === 'DELETE') {
        writes.push({ path: p });
        connectors = connectors.filter(c => c.id !== 'local');
        return json({ ok: true });
      }
      assert.equal(req.method(), 'GET');
      if (p === '/auth/status') return json({ ...config, authenticated: true, signup: 'open' });
      if (p === '/me') return json({ ...config, counts: { pending_questions: 0, unread_threads: 0 },
        storage: { attachment_bytes: 392490310, attachment_quota_bytes: 1073741824 } });
      if (p === '/events') return new Promise(() => {});
      if (p === '/messenger') return json({ enabled: true, link: null });
      if (p === '/push/subscriptions') return json({ subscriptions: [
        { id: 'one', endpoint: 'local-demo', user_agent: 'iPhone', created_at: now, last_success_at: now, failure_count: 0 },
        { id: 'two', endpoint: 'local-demo-2', user_agent: 'Windows', created_at: now, last_success_at: null, failure_count: 2 },
      ] });
      if (p === '/connectors') return json({ connectors });
      if (p.startsWith('/connectors/')) {
        settingsReads++;
        if (failOnce) {
          failOnce = false;
          return json({ error: { message: 'Temporary error' } }, 503);
        }
        return json({ connector: desktop, online: true, resources: [resource] });
      }
      return json({ tokens: [], threads: [], questions: [], sessions: [], resources: [], connectors: [], artifacts: [] });
    });
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await page.goto(base + '/settings?connector=laptop');
    await page.locator('#connector-laptop').waitFor();
    await capture('pairing');
    const sections = page.getByRole('navigation', { name: 'Settings sections' });
    const section = label => sections.getByRole('link', { name: label, exact: true });
    const checkWidth = async () => {
      for (const w of [320, 390, 740, 760, 810, width]) {
        await page.setViewportSize({ width: w, height });
        const overflow = await page.locator('.settings-page, .settings-layout, .settings-content, .setting, .connector-row, .settings-layout > nav a, .account-identity').evaluateAll(
          els => els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
        assert.deepEqual(overflow, [], 'horizontal scroll at ' + w + ': ' + overflow);
      }
    };
    assert.equal(await section('Agents').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('.connector-row').count(), 1);
    await page.locator('#connector-laptop summary').click();
    await checkWidth();
    await capture('review');
    await page.locator('#connector-laptop summary').click();
    await page.getByRole('link', { name: 'View all connections →' }).click();
    await page.locator('#connector-local').waitFor();
    await page.getByRole('link', { name: 'Trail journal' }).waitFor();
    await checkWidth();
    await capture('agents');
    await page.locator('#connector-local summary').click();
    const disconnect = page.locator('#connector-local').getByRole('button', { name: 'Disconnect' });
    await disconnect.click();
    const confirm = page.getByRole('dialog', { name: /Disconnect.*Workstation/ });
    await confirm.waitFor();
    await capture('disconnect');
    await page.keyboard.press('Escape');
    await confirm.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [], 'cancelling leaves the connection intact');
    await disconnect.click();
    await confirm.getByRole('button', { name: 'Disconnect' }).click();
    await page.locator('#connector-local').waitFor({ state: 'hidden' });
    assert.deepEqual(writes, [{ path: '/connectors/local' }]);
    const review = page.locator('#connector-laptop');
    await review.locator('summary').click();
    const check = label => review.getByRole('checkbox', { name: label, exact: true });
    const approve = review.getByRole('button', { name: 'Connect selected settings' });
    await check('Start sessions').uncheck();
    await check('Paid provider calls').uncheck();
    await check('Routing').uncheck();
    await check('Apply settings').uncheck();
    assert.ok(await approve.isDisabled());
    await check('Apply settings').check();
    await check('Trail journal').uncheck();
    assert.ok(await approve.isDisabled());
    await check('Trail journal').check();
    assert.ok(!(await check('Paid provider calls').isChecked()));
    await approve.click();
    await review.getByText('Offline', { exact: true }).waitFor();
    assert.deepEqual(writes[1], { path: '/connectors/laptop/approve', grants: [grant] });
    connectors = [desktop, laptop];
    await page.getByRole('link', { name: /Connect an agent/ }).click();
    await page.locator('#token-name').waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.locator('#connector-local').waitFor();
    await section('General').click();
    await page.locator('.device-row').first().waitFor();
    await page.getByText('Facebook Messenger').waitFor();
    await checkWidth();
    await capture('general');
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await section('Account').click();
    await page.locator('#display-name').waitFor();
    await page.getByText('Attachment storage').waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await checkWidth();
    const meter = page.getByRole('meter', { name: 'Attachment storage' });
    assert.equal(await meter.getAttribute('aria-valuetext'), '374 MB of 1.0 GB');
    await capture('account');
    await page.reload();
    await page.locator('#display-name').waitFor();
    assert.equal(await section('Account').getAttribute('aria-current'), 'page');
    const guide = page.getByRole('dialog', { name: 'Shortcuts and gestures' });
    await page.locator('#display-name').press('?');
    assert.equal(await guide.count(), 0, 'a question mark inside a field is text');
    await page.locator('#display-name').fill(user.display_name);
    await section('Help').click();
    await page.getByText('Install Finalechat').waitFor();
    await checkWidth();
    await capture('help');
    const version = page.locator('.app-version');
    const button = name => version.getByRole('button', { name, exact: true });
    await button('Check for updates').click();
    await version.getByText('Couldn’t check').waitFor();
    serverVersion = build;
    await button('Try again').click();
    await version.getByText('Up to date').waitFor();
    serverVersion = 'main-20261213084220-b1910fbc430f';
    await button('Check again').click();
    await button('Reload').waitFor();
    assert.deepEqual(await version.locator('code').allTextContents(), ['1335446', 'b1910fb']);
    assert.equal(await version.locator('time').first().getAttribute('datetime'), '2026-12-13T00:55:44.000Z');
    await button('Copy app version').click();
    assert.equal(await page.evaluate(() => window.copied), build);
    await button('Copy server version').click();
    assert.equal(await page.evaluate(() => window.copied), serverVersion);
    await checkWidth();
    await capture('versions');
    if (name === 'phone') {
      await page.setViewportSize({ width: 320, height });
      await capture('narrow');
      await page.setViewportSize({ width, height });
    }
    await page.evaluate(() => { window.denyCopy = true; });
    await button('Copy app version').click();
    await version.getByText(build, { exact: true }).waitFor();
    await button('Reload').click();
    await button('Check for updates').waitFor();
    assert.equal(await section('Help').getAttribute('aria-current'), 'page');
    const showGuide = page.getByRole('button', { name: 'Shortcuts and gestures' });
    await showGuide.focus();
    await page.keyboard.press('?');
    await guide.locator('.key-groups').waitFor();
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'detached' });
    assert.ok(await showGuide.evaluate(el => el === document.activeElement));
    await showGuide.click();
    const practice = guide.locator('.practice');
    await guide.locator(name === 'desktop' ? '.key-groups' : '.practice').waitFor();
    await capture('guide');
    if (name === 'desktop') await guide.getByRole('button', { name: 'Touch' }).click();
    const example = practice.locator('.body');
    for (const [type, clientX] of [['pointerdown', 68], ['pointermove', 150], ['pointerup', 150]]) {
      await example.dispatchEvent(type, { pointerType: 'touch', isPrimary: true, pointerId: 5, clientX, clientY: 300 });
    }
    await practice.getByText('Quote added').waitFor();
    await capture('practice');
    await practice.getByRole('button', { name: 'Try again' }).click();
    await practice.getByRole('button', { name: 'Reply', exact: true }).click();
    await practice.getByText('Quote added').waitFor();
    await guide.getByRole('button', { name: 'Keyboard' }).click();
    await guide.locator('.key-groups').waitFor();
    for (const w of [320, 390, 740, 760, 820, width]) {
      await page.setViewportSize({ width: w, height });
      assert.ok(await guide.locator('.guide-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await capture('keyboard');
    await guide.getByRole('button', { name: 'Close guide' }).click();
    await guide.waitFor({ state: 'detached' });
    laptop.expires_at = '2000-01-01T00:00:00Z';
    await page.goto(base + '/settings?connector=laptop');
    await page.getByText(/Pairing expired/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Connect selected settings' }).count(), 0);
    connectors = [desktop];
    await page.reload();
    await page.getByText(/connection is no longer available/).waitFor();
    assert.equal(await page.locator('.connector-row').count(), 0, 'do not offer the wrong machine');
    connectors = [desktop, ...Array.from({length: 8}, (_, index) => ({ ...desktop, name: 'Host ' + index, id: 'host-' + index }))];
    const baseline = settingsReads;
    await page.goto(base + '/settings?section=agents');
    await page.locator('#connector-host-7').waitFor();
    assert.equal(settingsReads, baseline, 'large lists defer settings payloads');
    const search = page.getByRole('searchbox', { name: 'Find agent or project' });
    await search.fill('host 7');
    assert.equal(await page.locator('.connector-row:visible').count(), 1);
    await search.fill('no such agent');
    await page.getByText('No matching connections.').waitFor();
    await search.press('Escape');
    assert.equal(await page.locator('.connector-row:visible').count(), 9);
    await search.fill('workstation');
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.locator('#connector-local .avatar').innerText(), 'CW');
    await capture('search');
    failOnce = true;
    const workstation = page.locator('#connector-local');
    await workstation.getByRole('button', { name: 'Show settings' }).click();
    await workstation.getByRole('button', { name: 'Retry' }).click();
    await workstation.getByRole('link', { name: 'Trail journal' }).waitFor();
    assert.equal(settingsReads - baseline, 2, 'only the expanded machine is loaded and retried');
    assert.equal(writes.length, 2);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS settings');
} finally {
  await browser.close();
  await server.close();
}
