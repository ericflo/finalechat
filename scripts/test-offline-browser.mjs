#!/usr/bin/env node
// Run after building the web app. Unlike the Vite fixtures this exercises
// the production service worker and a real loopback origin. No external API.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../internal/webassets/dist');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-offline';
await mkdir(shots, { recursive: true });
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const now = new Date().toISOString();
const user = { id: 'sample', display_name: 'Sam', email: 'sam@example.com', settings: { notify_all_messages: false, remote_mode: false }, created_at: now };
const thread = { id: 'story', title: 'Trail journal', agent: 'Claude Code', meta: {}, created_at: now, updated_at: now, last_activity_at: now,
  preview: 'Both icon options are ready.', preview_sender: 'agent', unread_count: 1, pending_questions: 0, archived_at: null, muted: false };
const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let offline = false;
let unavailable = false;
// Alternate between replicas in a rolling deployment. Only the new
// replica knows about the changed entry point.
const stylesheet = html.match(/\/assets\/style-[\w-]+\.css/)[0];
const nextStyle = '/assets/style-rollout.css';
const entry = html.match(/\/assets\/main-[\w-]+\.js/)[0];
const changed = '/assets/main-rollout.js';
const nextHTML = html.replace(entry, changed).replace(stylesheet, nextStyle)
  .replace(/(name="finalechat-version" content=")[^"]+"/, '$1next"');
const clientVersion = decodeURIComponent(html.match(/name="finalechat-version" content="([^"]+)"/)[1]);
const worker = await readFile(path.join(root, 'sw.js'), 'utf8');
const updatedWorker = worker.replace(clientVersion, 'next');
assert.notEqual(worker, updatedWorker);
let upgrade = false;
let rollout = '';
let requests = 0;
const server = createServer(async (req, res) => {
  if (offline) return res.destroy();
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  // Simulate browser eviction of ordinary HTTP cache entries. Only the
  // explicitly saved Cache Storage responses should survive the disconnect.
  res.setHeader('Cache-Control', 'no-store');
  const reply = (data, type, status = 200) => res.writeHead(status, { 'Content-Type': type }).end(data);
  const json = v => reply(JSON.stringify(v), 'application/json');
  if (req.method !== 'GET') return reply('', 'text/plain', 405);
  if (p === '/api/v1/auth/status') return json({ authenticated: true, push_enabled: true, signup: 'open', user });
  if (p === '/api/v1/saved-messages') return json({ messages: [] });
  if (p === '/api/v1/threads') return json({ threads: [thread] });
  if (p === '/api/v1/me') return json({ user, push_enabled: true, counts: { pending_questions: 0, unread_threads: 1 } });
  if (p === '/api/v1/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('event: ready\ndata: {"counts":{"pending_questions":0,"unread_threads":1}}\n\n');
    return;
  }
  if (p.startsWith('/api/')) return json({ messages: [], subscriptions: [], tokens: [], questions: [], sessions: [], connectors: [], resources: [], artifacts: [] });
  if (['/', '/settings', '/board', '/saved', '/search'].includes(p)) {
    return unavailable ? reply('Unavailable', 'text/plain', 503) : reply(rollout ? nextHTML : html, 'text/html');
  }
  if (p === '/sw.js' && upgrade) return reply(updatedWorker, types['.js']);
  if (p === nextStyle) return reply(await readFile(path.join(root, stylesheet)), types['.css']);
  if (p === changed) {
    requests++;
    if (rollout !== 'ready') return reply('Missing asset', 'text/plain', 404);
    return reply(await readFile(path.join(root, entry)), types['.js']);
  }
  if (!/^\/(?:sw\.js|manifest\.webmanifest|(?:assets|icons)\/[\w.-]+)$/.test(p)) return reply('', 'text/plain', 404);
  try {
    reply(await readFile(path.join(root, p)), types[path.extname(p)] || 'application/octet-stream');
  } catch {
    reply('', 'text/plain', 404);
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
try {
  // On the first visit no worker is present to retry a stale replica's
  // 404. The shell must recover even if main itself never executes.
  for (const [name, width, height] of [['desktop', 1280, 900], ['phone', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block', colorScheme: name === 'phone' ? 'dark' : 'light' });
    page.setDefaultTimeout(6000);
    const url = base + '/?filter=all#unread';
    const initial = name === 'desktop' ? 'main' : 'style';
    let failure = initial;
    let documents = 0;
    await page.route('**/*', route => {
      const request = route.request();
      if (request.isNavigationRequest()) documents++;
      const path = new URL(request.url()).pathname;
      const style = path.endsWith('.css');
      const entry = path.startsWith('/assets/main-') && path.endsWith('.js');
      if (failure && (failure === 'style' ? style : entry)) {
        if (failure !== 'persistent') failure = '';
        return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Missing asset' });
      }
      return route.continue();
    });
    await page.goto(url);
    const item = page.locator('.inbox').getByText(thread.title, { exact: true }).first();
    await item.waitFor();
    assert.equal(page.url(), url);
    assert.equal(documents, 2, initial + ' should recover with one reload');
    assert.equal(await page.locator('.inbox').evaluate(el => getComputedStyle(el).display), 'flex');
    failure = 'persistent';
    await page.reload();
    const retry = page.getByRole('link', { name: 'Try again' });
    await page.getByText('Finalechat couldn’t load.').waitFor();
    assert.equal(documents, 4, 'one more retry allowed after a successful boot');
    const file = path.join(shots, name + '-recovery.png');
    await page.screenshot({ path: file, animations: 'disabled' });
    console.log(file);
    failure = '';
    await retry.click();
    await item.waitFor();
    assert.equal(page.url(), url);
    assert.equal(documents, 5);
    // Never loop if the browser denies the reload guard.
    await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', {
      get() { throw new DOMException('Storage disabled', 'SecurityError'); },
    }));
    failure = 'persistent';
    await page.reload();
    await page.getByText('Finalechat couldn’t load.').waitFor();
    assert.equal(documents, 6);
    failure = '';
    await retry.click();
    await item.waitFor();
    assert.equal(documents, 7);
    await page.close();
  }
  for (const [name, width, height] of [['phone',390,844], ['tablet',820,1180], ['desktop',1280,900]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: name !== 'desktop' });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    const inbox = page.locator('.inbox');
    const item = inbox.getByText(thread.title, { exact: true });
    // Allow both the initial fetch and the EventSource ready catch-up to
    // settle. WebKit can report a page error if a navigation cancels either.
    const openOnline = async url => {
      const response = await page.goto(url);
      await page.waitForFunction(() =>
        performance.getEntriesByName(location.origin + '/api/v1/live-sessions').length >= 2);
      return response;
    };
    await openOnline(base);
    await item.first().waitFor();
    await page.waitForFunction(() => navigator.serviceWorker.controller && localStorage.getItem('fc.snapshot')?.includes('Trail journal'));
    assert.equal(await page.locator('.update-ready').count(), 0, 'first install is not an update');
    const saved = await page.evaluate(async () => {
      const keys = await caches.keys();
      const paths = [];
      for (const key of keys) {
        for (const req of await (await caches.open(key)).keys()) paths.push(new URL(req.url).pathname);
      }
      return paths;
    });
    const required = await page.evaluate(() => [...document.querySelectorAll('link[rel=stylesheet],link[rel=modulepreload],script[src]')]
      .map(el => new URL(el.href || el.src).pathname));
    for (const path of [...required, '/manifest.webmanifest', '/icons/icon-192.png']) assert.ok(saved.includes(path), 'missing ' + path);
    assert.ok(!saved.some(path => path.startsWith('/api/')), 'account data must not enter the shell cache');
    const version = page.locator('meta[name="finalechat-version"]');
    const installed = await version.getAttribute('content');
    const target = base + '/settings?section=help#about';
    let navigations = 0;
    const count = req => { if (req.isNavigationRequest()) navigations++; };
    page.on('request', count);
    requests = 0;
    rollout = 'mixed';
    await openOnline(target);
    const about = page.getByRole('heading', { name: 'About' });
    await about.waitFor();
    assert.equal(await version.getAttribute('content'), installed);
    assert.equal(page.url(), target);
    assert.equal(navigations, 1, 'the old shell should render without a reload');
    assert.ok(requests > 0, 'checked the new entry point');
    const hasStyle = () => page.evaluate(async path => !!await caches.match(path), nextStyle);
    assert.equal(await hasStyle(), false, 'a partial release should not enter the installed cache');
    await capture('mixed');
    rollout = 'ready';
    await page.reload();
    await about.waitFor();
    assert.equal(await hasStyle(), true);
    assert.equal(await version.getAttribute('content'), 'next');
    assert.equal(navigations, 2);
    page.off('request', count);
    await capture('updated');
    rollout = '';
    await openOnline(base);
    await item.first().waitFor();
    // An installed app should also restore this device’s theme before
    // displaying a snapshot, even without a network response.
    await page.evaluate(() => localStorage.setItem('fc.appearance', 'dark'));
    // Test a cold start. Close the online document and its event stream
    // before disconnecting the server during the next navigation.
    await page.goto('about:blank');
    offline = true;
    await page.context().setOffline(true);
    await page.goto(base);
    await item.first().waitFor();
    await page.getByRole('button', { name: 'Showing saved inbox Retry' }).waitFor();
    assert.ok(await page.evaluate(async () => {
      const stamp = document.querySelector('meta[name="finalechat-version"]')?.content;
      return stamp && (await caches.keys()).includes('fc-shell-' + decodeURIComponent(stamp));
    }), 'the offline HTML should still identify the installed release');
    assert.equal(await page.locator('.inbox-welcome, .inbox-tip').count(), 0);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(17, 17, 20)');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')]
      .every(el => el.content === getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())));
    await capture('offline');
    assert.equal(await inbox.evaluate(el => getComputedStyle(el).display), 'flex');
    assert.ok(await inbox.locator('.topbar-title img').evaluate(img => img.naturalWidth > 0));
    assert.ok(await page.evaluate(async () => (await fetch('/manifest.webmanifest')).ok));
    // Network is reachable again, even if the browser has not dispatched
    // its automatic online event yet. The manual retry should resync.
    offline = false;
    await page.locator('.status-strip').click();
    await page.context().setOffline(false);
    await page.locator('.status-strip').waitFor({ state: 'hidden' });
    await item.first().waitFor();
    unavailable = true;
    const recovery = await openOnline(base + '/settings');
    assert.equal(recovery.status(), 200, 'use installed shell when the server is restarting');
    await page.locator('.settings-list').first().waitFor();
    const bookmarks = await openOnline(base + '/saved');
    assert.equal(bookmarks.status(), 200, 'saved messages can boot from the installed shell');
    await page.getByText('Keep a message handy').waitFor();
    assert.equal(await page.evaluate(async () => !!await caches.match('/api/v1/saved-messages')), false);
    const board = await openOnline(base + '/board');
    assert.equal(board.status(), 200, 'watchlist can boot from the installed shell');
    await page.getByRole('article', { name: 'Trail journal' }).waitFor();
    assert.equal(await page.evaluate(async () => !!await caches.match('/api/v1/threads/story/messages?limit=5')), false);
    const search = await openOnline(base + '/search');
    assert.equal(search.status(), 200, 'message search can boot from the installed shell');
    await page.getByText('Find a message or file').waitFor();
    unavailable = false;
    await openOnline(base);
    await item.first().waitFor();
    if (name === 'desktop') {
      // An early service worker must be able to install on a later attempt.
      const update = () => page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        await registration.update();
        const worker = registration.installing || registration.waiting || registration.active;
        const settled = () => ['activated', 'redundant'].includes(worker.state);
        if (!settled()) await new Promise(resolve => {
          const timeout = setTimeout(resolve, 5000);
          worker.addEventListener('statechange', () => {
            if (!settled()) return;
            clearTimeout(timeout);
            resolve();
          });
        });
        return worker.state;
      });
      upgrade = true;
      assert.equal(await update(), 'redundant', 'the worker is ahead of the HTML');
      rollout = 'mixed';
      assert.equal(await update(), 'redundant', 'the entry point is unavailable');
      const shells = () => page.evaluate(async () => (await caches.keys()).filter(key => key.startsWith('fc-shell-')));
      assert.deepEqual(await shells(), ['fc-shell-' + clientVersion]);
      assert.equal(await page.locator('.update-ready').count(), 0, 'an incomplete update is not ready');
      rollout = 'ready';
      assert.equal(await update(), 'activated');
      assert.deepEqual(await shells(), ['fc-shell-next']);
      const settings = page.getByRole('link', { name: 'Settings', exact: true });
      await page.locator('.inbox .update-ready').waitFor();
      assert.equal(await version.getAttribute('content'), installed, 'do not reload a live tab');
      await capture('ready');
      await settings.click();
      await page.locator('nav .update-ready').click();
      await page.getByText('Update ready', { exact: true }).waitFor();
      await capture('versions');
      unavailable = true;
      await page.getByRole('button', { name: 'Reload' }).click();
      await page.getByRole('button', { name: 'Check for updates' }).waitFor();
      assert.equal(await version.getAttribute('content'), 'next');
      assert.equal(await page.locator('.update-ready').count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS offline inbox, rolling releases, worker updates and recovery');
} finally {
  server.closeAllConnections();
  await browser.close();
  server.close();
}
