#!/usr/bin/env node
// The public demo must work without touching any account or live agent.
// Uses the same separate Playwright installation as test-inbox-browser.mjs.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwright = await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const shots = process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-home';
await mkdir(shots, { recursive: true });
const server = await createServer({ root: path.join(root, 'web'), configFile: false, plugins: [react()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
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
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === base && route.request().method() === 'GET') {
        if (url.pathname === '/api/v1/auth/status') return route.fulfill({ json: { authenticated: false, signup: 'open' } });
        if (!url.pathname.startsWith('/api/')) return route.continue();
      }
      errors.push('Unexpected request ' + url.pathname);
      return route.abort();
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    });
    await page.goto(base + '/');
    const ship = page.getByRole('radio', { name: 'Ship it' });
    const send = page.locator('.home-phone .q-send');
    const again = page.getByRole('button', { name: 'Ask again' });
    const replayTop = () => again.evaluate(el => el.getBoundingClientRect().top);
    const stable = async before => assert.ok(Math.abs(await replayTop() - before) < 1,
      'the agent reply moved the replay button');
    await send.waitFor();
    const button = await send.boundingBox();
    assert.ok(button.y + button.height <= height, 'can try the demo without scrolling');
    assert.ok(await send.isDisabled());
    await page.locator('.video-facade img').evaluate(el => el.decode());
    const capture = async (state) => {
      const file = path.join(shots, `${engine}-${name}-${state}.png`);
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log(file);
    };
    await capture('home');
    const menu = page.getByRole('button', { name: 'Site menu' });
    const links = page.locator('#site-links');
    if (name !== 'desktop') {
      await menu.focus();
      await menu.press('Enter');
      await menu.press('Tab');
      assert.ok(await links.locator('a').first().evaluate(el => el === document.activeElement));
      await page.keyboard.press('Escape');
      assert.ok(await menu.evaluate(el => el === document.activeElement));
      assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      await menu.tap();
      await links.waitFor();
      assert.equal(await links.getByRole('link', { name: 'Agent guide' }).getAttribute('href'), '/agents');
      assert.equal(await links.getByRole('link', { name: 'API reference' }).getAttribute('href'), '/api/');
      await capture('menu');
      await page.touchscreen.tap(8, 90);
      await links.waitFor({ state: 'detached' });
    } else {
      assert.equal(await menu.isVisible(), false);
    }
    await ship.click();
    assert.match(await send.innerText(), /Ship it/);
    await ship.press('ArrowRight');
    assert.match(await send.innerText(), /Hold/);
    await send.click();
    const holding = await replayTop();
    if (name === 'desktop') {
      const line = await page.locator('.demo-wire').boundingBox();
      const terminal = await page.locator('.home-term').boundingBox();
      const phone = await page.locator('.home-phone').boundingBox();
      assert.ok(Math.abs(line.y - terminal.y - terminal.height) <= 2, 'line reaches the terminal');
      assert.ok(Math.abs(line.x + line.width - phone.x) <= 2, 'line reaches the phone');
      await page.locator('.demo-signal').evaluate(el => {
        const animation = el.getAnimations()[0];
        animation.pause();
        animation.currentTime = 180;
      });
      await page.screenshot({ path: path.join(shots, 'desktop-signal.png') });
    }
    await page.getByText('Holding. Staging stays as it is.', { exact: true }).waitFor();
    assert.equal(await page.locator('.home-term .out').innerText(), 'Hold');
    await stable(holding);
    assert.ok(await again.evaluate(el => el === document.activeElement));
    await capture('answered');
    await again.click();
    assert.ok(await ship.evaluate(el => el === document.activeElement));
    assert.ok(await send.isDisabled());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ship.click();
    await send.click();
    const shipping = await replayTop();
    assert.equal(await page.locator('.demo-signal').isVisible(), false);
    assert.equal(await page.locator('.demo-typing i').first().evaluate(el => el.getAnimations().length), 0);
    await page.getByText('Promoting v1.2.0 to production.', { exact: true }).waitFor();
    await stable(shipping);
    await again.click();
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // Fragment navigation used to be undone by the router's scroll restoration.
    for (const id of ['explainer', 'self-host', 'setup', ...(name === 'desktop' ? [] : ['examples'])]) {
      const previousY = await page.evaluate(() => window.scrollY);
      if (name !== 'desktop' && (id === 'setup' || id === 'examples')) {
        await menu.tap();
        await links.locator(`a[href="#${id}"]`).tap();
        await links.waitFor({ state: 'detached' });
      } else {
        await page.locator(`a[href="#${id}"]`).first().click();
      }
      const section = page.locator('#' + id);
      await page.waitForFunction(id => document.activeElement.id === id && scrollY > 0, id);
      const { y, height: sectionHeight } = await section.boundingBox();
      assert.ok(y >= 0 && (y < 20 || y + sectionHeight <= height + 1), 'section visible at ' + id);
      await page.goBack();
      await page.waitForFunction(y => !location.hash && Math.abs(window.scrollY - y) < 2, previousY);
      await page.evaluate(() => document.activeViewTransition?.finished);
    }
    const sample = page.locator('#sample');
    if (name === 'desktop') {
      await page.getByRole('link', { name: 'Try inbox' }).click();
      await page.waitForFunction(() => location.hash === '#sample');
    } else {
      await menu.tap();
      await links.getByRole('link', { name: /Try the inbox/ }).tap();
      await page.waitForFunction(() => location.hash === '#sample' && document.activeElement.id === 'sample');
    }
    await page.waitForFunction(() => Math.abs(document.querySelector('#sample').getBoundingClientRect().top - 12) < 2);
    await capture('inbox');
    const moon = sample.getByRole('button', { name: 'Moonlight' });
    const sunrise = sample.getByRole('button', { name: 'Sunrise' });
    await moon.click();
    assert.equal(await moon.getAttribute('aria-pressed'), 'true');
    await sample.getByText('All caught up').waitFor();
    await sample.getByText('I’ll use Moonlight for the next build.').waitFor();
    await capture('choice');
    const design = sample.getByRole('radio', { name: /Trail journal/ });
    await design.press('ArrowDown');
    await sample.getByRole('progressbar', { name: 'Tests passed' }).waitFor();
    await sample.getByText('Compare response times').click();
    await sample.getByText(/Median search time/).waitFor();
    if (name === 'desktop') await capture('tests');
    await sample.getByRole('radio', { name: /Release notes/ }).click();
    await sample.getByText('View session activity').click();
    await sample.getByText('Checked all 12 links').waitFor();
    await design.click();
    assert.equal(await moon.getAttribute('aria-pressed'), 'true');
    await sunrise.click();
    assert.equal(await moon.getAttribute('aria-pressed'), 'false');
    assert.equal(await sunrise.getAttribute('aria-pressed'), 'true');
    for (const question of await sample.locator('.sample-faq details').all()) {
      await question.locator('summary').click();
      await question.locator('p').waitFor();
      await question.locator('summary').click();
    }
    const setup = page.locator('#setup');
    const copy = async (root, label) => {
      await root.getByRole('button', { name: 'Copy command for ' + label, exact: true }).click();
      return page.evaluate(() => window.copied);
    };
    await setup.evaluate(el => el.scrollIntoView());
    await setup.getByRole('radio', { name: 'Codex' }).click();
    assert.equal(await setup.locator('code').last().innerText(), 'finalechat install codex');
    await capture('setup');
    assert.equal(await copy(setup, 'Install the CLI'), `curl -fsSL ${base}/install.sh | FINALECHAT_URL=${base} sh`);
    assert.equal(await copy(setup, 'Sign in'), `finalechat --url ${base} login`);
    assert.equal(await copy(setup, 'Connect Codex'), 'finalechat install codex');
    await setup.getByRole('radio', { name: 'Codex' }).press('ArrowRight');
    assert.equal(await copy(setup, 'Connect Antigravity'), 'finalechat install antigravity');
    await setup.getByRole('radio', { name: 'Claude Code' }).click();
    assert.equal(await copy(setup, 'Connect Claude Code'), 'finalechat install claude-code');
    const examples = page.locator('.home-examples');
    assert.match(await copy(examples, 'Ask a question and wait'), /^finalechat ask -t ext:quickstart/);
    await examples.getByRole('radio', { name: 'cURL' }).click();
    const request = await copy(examples, 'Ask a question and wait');
    assert.ok(request.includes('Authorization: Bearer $FINALECHAT_TOKEN'));
    assert.ok(request.includes(base + '/api/v1/threads/ext:quickstart/questions?wait=600'));
    assert.deepEqual(JSON.parse(request.split("-d '")[1].slice(0,-1)).options, [{label:'Phone'}, {label:'Desktop'}]);
    await examples.evaluate(el => el.scrollIntoView());
    if (name === 'desktop') await capture('examples');
    if (name === 'phone') {
      await page.evaluate(() => window.scrollTo(0, 0));
      await menu.tap();
      await page.setViewportSize({ width: 660, height: 320 });
      await links.locator('a').last().scrollIntoViewIfNeeded();
      await capture('landscape-menu');
      await page.setViewportSize({ width: 900, height });
      await links.waitFor({ state: 'detached' });
      for (const w of [320, 360, 370, 396, 415, 516, 640, 700, 740, 760, 880, 960, 1024]) {
        await page.setViewportSize({ width: w, height });
        const overflow = await page.locator('.sample-inbox label, .sample-options button, .sample-thread, .sample-board, .home-nav, .home-links, .home-phone, .home-term-body, .setup-command pre, .setup-choice, .home-setup, .home-examples, .setup-choice label').evaluateAll(elements =>
          elements.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className));
        assert.deepEqual(overflow, [], 'layout at ' + w);
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS public demo, keyboard, replay, anchor navigation and layout');
} finally {
  await browser.close();
  await server.close();
}
