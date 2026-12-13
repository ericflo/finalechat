#!/usr/bin/env node
// Exercise chapter seeking and recovery without streaming the external film.
// Keep the MP4 request pending and control when metadata and errors arrive.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-explainer';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors = [];
try {
  for (const [name, width, height] of [['phone', 390, 844], ['narrow', 320, 568], ['tablet', 820, 1180], ['desktop', 1440, 950]]) {
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: name !== 'desktop', serviceWorkers: 'block',
      colorScheme: engine === 'webkit' ? 'dark' : 'light',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    let requests = 0;
    await page.route('**/*', route => {
      if (route.request().url() === 'https://finalechat-explainer.neuralcolumn.com/finalechat-small.mp4') {
        requests++;
        return;
      }
      const url = new URL(route.request().url());
      if (url.origin === base && route.request().method() === 'GET') {
        if (url.pathname === '/api/v1/auth/status') return route.fulfill({ json: { authenticated: false, signup: 'open' } });
        if (!url.pathname.startsWith('/api/')) return route.continue();
      }
      errors.push('Unexpected request ' + url.pathname);
      return route.abort();
    });

    await page.addInitScript(() => {
      window.plays = 0;
      const positions = new WeakMap();
      Object.defineProperties(HTMLMediaElement.prototype, {
        play: { value: async () => { window.plays++; } },
        readyState: { get() { return positions.has(this) ? 1 : 0; } },
        currentTime: {
          get() { return positions.get(this) ?? 0; },
          set(time) { positions.set(this, time); },
        },
      });
    });
    await page.goto(base + '/');
    await page.locator('.home-watch').click();
    await page.locator('.video-facade img').evaluate(el => el.decode());
    await page.waitForFunction(() => document.activeElement.id === 'explainer');
    const capture = async state => {
      const file = path.join(shots, name + '-' + state + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const frame = await page.locator('.video-frame').boundingBox();
      const area = await page.locator('.explainer-player').boundingBox();
      assert.ok(frame.x + frame.width <= area.x + area.width + 1 && frame.x >= area.x - 1, 'frame fits its column');
    };
    const toggle = page.locator('.film-toggle');
    const chapters = page.locator('.film-chapters button');
    const player = page.locator('video');
    await capture('poster');
    if (name !== 'desktop') {
      assert.ok(!await chapters.first().isVisible());
      await toggle.tap();
    }
    assert.equal(await chapters.count(), 8);
    await capture('chapters');
    assert.equal(requests, 0);
    assert.equal(await player.count(), 0);
    const activate = el => name === 'desktop' ? el.press('Enter') : el.tap();
    await activate(chapters.nth(2));
    await activate(chapters.nth(4));
    await player.evaluate(v => v.dispatchEvent(new Event('error')));
    await page.getByRole('button', { name: 'Retry at 8:17' }).click();
    assert.equal(await player.evaluate(v => v.currentTime), 0);
    await player.dispatchEvent('loadedmetadata');
    assert.equal(await player.evaluate(v => v.currentTime), 497.41);
    await activate(chapters.nth(7));
    assert.equal(await player.evaluate(v => v.currentTime), 831.9);
    assert.equal(await page.evaluate(() => window.plays), 4);
    await player.evaluate(v => { v.currentTime = 306.42; v.dispatchEvent(new Event('timeupdate')); });
    await page.locator('.film-chapters button[aria-current]').filter({ hasText: 'Inbox and notifications' }).waitFor();
    await capture('selected');
    await player.evaluate(v => v.dispatchEvent(new Event('error')));
    const retry = page.getByRole('button', { name: 'Retry at 5:06' });
    await retry.waitFor();
    await capture('retry');
    await retry.click();
    await player.dispatchEvent('loadedmetadata');
    assert.equal(await player.evaluate(v => v.currentTime), 306.42);
    if (name !== 'desktop') {
      await toggle.tap();
      assert.match(await toggle.textContent(), /Inbox and notifications/);
      assert.ok(!await chapters.first().isVisible());
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS explainer lazy loading, responsive chapters, pending seek, position tracking and retry');
} finally {
  await browser.close();
  await server.close();
}
