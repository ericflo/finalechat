#!/usr/bin/env node
// "Load earlier messages" in Chromium, phone and desktop, against mocked
// APIs: a long thread whose questions sit near its start. Every page the
// button brings in lands directly under it, so the top of the conversation
// moves each time until the first message shows. An answered question waits
// for its page and then sits in time order; a pending one stays in view
// above the button until its page arrives.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from '../web/node_modules/vite/dist/node/index.js';
import react from '../web/node_modules/@vitejs/plugin-react/dist/index.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const playwright=await import(pathToFileURL(process.env.FINALECHAT_PLAYWRIGHT_MODULE || '/tmp/finalechat-browser-tools/node_modules/playwright/index.mjs').href);
const shots=process.env.FINALECHAT_SCREENSHOTS || '/tmp/finalechat-thread-history';
await mkdir(shots,{recursive:true});

const start=Date.parse('2026-11-22T11:00:00Z');
const at=s=>new Date(start+s*1000).toISOString();
// 357 messages, 30s apart: the first page holds the newest 100, three more
// pages reach back to the first.
const total=357;
const mid=i=>`m${String(i).padStart(4,'0')}`;
const messages=Array.from({length:total},(_,i)=>({id:mid(i),thread_id:'thread',sender:i%2?'user':'agent',origin:'token',body:`Message ${i}`,format:'text',importance:'normal',meta:{},created_at:at(i*30),attachments:[]}));
// A pasted log line wider than the viewport in a right-aligned user bubble.
const logMessage = messages[total - 2];
Object.assign(logMessage, { origin: 'session', format: 'markdown', body: ['```', 'log entry '.repeat(100), '```'].join('\n') });
// Results in a folded report, an earlier page, a file and a long log.
messages[352].body = 'I checked the mobile and tablet layouts in dark mode.';
messages[351].body = 'What changed in the inbox?';
Object.assign(messages[350], {
  body: '## Inbox improvements\n\nThe search field stays visible. **Keyboard shortcuts** now work in the inbox and in conversations.\n\nAll 71 checks passed.',
  format: 'markdown', meta: { kind: 'relay_report', agent: 'codex', tools: 4, duration_ms: 60000 },
});
messages[349].body = 'How did the accessibility checks go?';
messages[348].body = 'I added focus rings to the new controls.';
messages[347].body = 'How does it look with a keyboard?';
messages[346].body = 'I checked navigation in Firefox and WebKit.';
[
  'I moved the search box above the filters.',
  'Can I still see unread counts?',
  'Yes. They stay beside the filter, even on a small phone.',
  'And if I have a question waiting?',
  'The question stays above your conversations. You can answer it right there.',
  'Great. What about the tablet layout?',
  'The list and question fit side by side in landscape.',
  'How does it feel with touch?',
  'I gave each action more space and tested it in both orientations.',
  'Let’s try that.',
].forEach((body, i) => { messages[334 + i].body = body; });
messages[306].body = 'Keyboard shortcuts work on the settings page.';
messages[210].body = 'We should support a keyboard in the inbox.';
messages[212].body = 'This sentence came from the earlier page.';
messages[284].attachments = [{ kind: 'file', id: 'f', filename: 'report[1].txt', size: 50, url: '/example' }];
messages[290].body = Array.from({ length: 160 }, (_, i) => i === 141 ? 'Unique line in log' : 'Line ' + i).join('\n');
const question=(id,i,status)=>({id,thread_id:'thread',prompt:`Question ${id}`,options:[{id:'yes',label:'Yes'}],allow_freeform:false,multi_select:false,status,answer:status==='answered'?{selected:['yes']}:null,meta:{},created_at:at(i*30+10),answered_at:status==='answered'?at(i*30+20):null,expires_at:null});
// Between messages 20 and 21, and 40 and 41: both older than every message
// on the first three pages.
const questions=[question('q-answered',20,'answered'),question('q-pending',40,'pending')];

questions[1].prompt = 'Do you want to keep the search field visible?';

const server=await createServer({root:path.join(root,'web'),configFile:false,plugins:[react()],server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'warn'});
await server.listen();const base=server.resolvedUrls.local[0].replace(/\/$/,'');
const engine = process.env.FINALECHAT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({ executablePath: process.env.FINALECHAT_BROWSER_PATH });
const errors=[];
// The conversation as rendered, top to bottom: questions, messages and the
// button, by id.
const layout=page=>page.$$eval('.messages [data-question-id], .messages [id^="message-"], .messages > button',els=>els.map(e=>e.dataset.questionId?`q:${e.dataset.questionId}`:e.id?e.id.slice(8):e.textContent.trim()==='Load earlier messages'||e.textContent.trim()==='Loading…'?'button':`other:${e.textContent.trim()}`));
try {
 for(const [name,width,height] of [['phone',390,844],['tablet',820,1180],['desktop',1440,1000]]) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:name !== "desktop",deviceScaleFactor:1});
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>errors.push(String(e)));
  let pending = [];
  let currentQuestions = questions;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());const p=url.pathname;
   if(url.origin!==base) throw Error('Unexpected outbound request '+url.origin);
   const json=v=>route.fulfill({json:v});
   if(!p.startsWith('/api/')) return route.continue();
   if(p==='/api/v1/threads/thread') return json({thread:{id:'thread',external_id:'eagent:1',title:'Inbox redesign',agent:'eagent',meta:{},unread_count:0,pending_questions:1,last_read_at:at(total*30),created_at:at(0)}});
   if(p==='/api/v1/threads/thread/messages') {
    const limit=Number(url.searchParams.get('limit')||100);const before=url.searchParams.get('before');
    if (url.searchParams.has('after')) return json({ messages: pending, has_more: false });
    const end=before?messages.findIndex(m=>m.id===before):total;assert.ok(end>=0);
    const from=Math.max(0,end-limit);
    return json({messages:messages.slice(from,end),has_more:from>0});
   }
   if(p==='/api/v1/threads/thread/questions') return json({questions: currentQuestions});
   if(p==='/api/v1/threads/thread/settings') return json({resources:[]});
   if(p.endsWith('/artifacts')) return json({artifacts:[]});
   if(p.endsWith('/read')) return json({ok:true});
   throw Error('Unexpected fixture request '+p);
  });
  await page.goto(base+'/tests/artifacts.html?thread');
  await page.locator(`#message-${mid(total-1)}`).waitFor();
  const logLayout = await page.locator(`#message-${logMessage.id}`).evaluate(message => {
    const row = message.getBoundingClientRect();
    const bubble = message.querySelector('.bubble').getBoundingClientRect();
    const code = message.querySelector('pre');
    code.scrollLeft = 100;
    return { rowLeft: row.left, bubbleLeft: bubble.left, rowRight: row.right, bubbleRight: bubble.right, codeScroll: code.scrollLeft };
  });
  assert.ok(logLayout.bubbleLeft >= logLayout.rowLeft - 1 && logLayout.bubbleRight <= logLayout.rowRight + 1,
    `${name}: log bubble extends outside its message row: ${JSON.stringify(logLayout)}`);
  assert.ok(logLayout.codeScroll > 0, `${name}: long lines must scroll inside the code block`);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } }));
  const block = page.locator(`#message-${logMessage.id} .code-block`);
  await block.getByRole('button', { name: 'Copy code' }).click();
  await block.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal(await page.evaluate(() => window.copied), await block.locator('pre').textContent());
  let order=await layout(page);
  // Newest page only: the pending question is held above the button, the
  // answered one waits for its page.
  assert.deepEqual(order.slice(0,3),['q:q-pending','button',mid(total-100)],`${name}: first page ${order.slice(0,4)}`);
  assert.ok(!order.includes('q:q-answered'),`${name}: an answered question from an unloaded page shows`);
  for(let loaded=100;loaded<total;loaded+=100) {
   // Scrolled up to the button, as a reader would be.
   await page.evaluate(()=>scrollTo(0,0));
   const prev=`#message-${mid(total-loaded)}`;
   const before=await page.$eval(prev,e=>e.getBoundingClientRect().top);
   await page.getByRole('button',{name:'Load earlier messages'}).click();
   const oldest=Math.max(0,total-loaded-100);
   await page.locator(`#message-${mid(oldest)}`).waitFor({state:'attached'});
   await page.waitForFunction(()=>![...document.querySelectorAll('.messages > button')].some(b=>b.textContent.trim()==='Loading…'));
   order=await layout(page);
   // The new page sits right under the button (or at the top once the
   // first message is in), so scrolling up shows something new each time.
   const top=order.filter(k=>k!=='q:q-pending'||oldest<=40);
   const expected=oldest>0?['button',mid(oldest)]:[mid(oldest)];
   assert.deepEqual(top.slice(0,expected.length),expected,`${name}: after loading to ${oldest}, top is ${order.slice(0,4)}`);
   // The reader stays where they were: what was the oldest message does
   // not move on screen, and the new page waits above it.
   const after=await page.$eval(prev,e=>e.getBoundingClientRect().top);
   assert.ok(Math.abs(after-before)<2,`${name}: anchor moved ${before} -> ${after} after loading to ${oldest}`);
  }
  assert.ok(!order.includes('button'),`${name}: button still shown with everything loaded`);
  // Every question in time order once its page is in, the pending one too.
  const pos=k=>order.indexOf(k);
  assert.ok(pos('m0020')<pos('q:q-answered')&&pos('q:q-answered')<pos('m0021'),`${name}: answered question out of order`);
  assert.ok(pos('m0040')<pos('q:q-pending')&&pos('q:q-pending')<pos('m0041'),`${name}: pending question out of order`);
  assert.equal(order.filter(k=>k==='q:q-pending').length,1,`${name}: pending question shown twice`);
  // One shortcut reaches the message actions already on screen. The
  // arrows follow messages across question cards and page boundaries.
  const composer = page.locator('.composer textarea');
  await composer.fill('Keep my draft');
  // Check the browser still owns this combination inside the field
  // without starting Chromium's native animated Page Up.
  assert.ok(await composer.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true,
  }))));
  assert.ok(await composer.evaluate(el => el === document.activeElement));
  await page.getByRole('button', { name: 'Thread options' }).focus();
  await page.locator('#message-m0336').evaluate(el => el.scrollIntoView({block:'center'}));
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press('Alt+ArrowUp');
  const activeMessage = () => page.evaluate(() => document.activeElement.closest('.msg')?.id);
  assert.match(await activeMessage(), /message-m03/);
  assert.equal(await page.evaluate(() => scrollY), scroll);
  const step = async (key, index) => {
    await page.keyboard.press(key);
    assert.equal(await activeMessage(), 'message-' + mid(index), name + ' ' + key);
    const bounds = await page.evaluate(() => {
      const rect = document.activeElement.getBoundingClientRect();
      return [rect.top, rect.bottom, document.querySelector('.topbar').getBoundingClientRect().bottom,
        document.querySelector('.composer-wrap').getBoundingClientRect().top];
    });
    assert.ok(bounds[0] >= bounds[2] - 1 && bounds[1] <= bounds[3] + 1, JSON.stringify({ key, index, bounds }));
  };
  await step('Home', 0);
  await step('ArrowUp', 0);
  await page.locator('#message-m0020 .message-actions button').first().focus();
  await step('ArrowDown', 21);
  await step('End', total - 1);
  await step('ArrowDown', total - 1);
  for (let i = total - 2; i >= 350; i--) await step('ArrowUp', i);
  const direct = await page.locator('#message-m0350 .bookmark:focus').count();
  await step(await page.locator('.messages.transcript').count() ? 'ArrowRight' : 'ArrowLeft', 350);
  assert.ok(await page.locator('#message-m0350 .report-toggle:focus').count());
  await page.keyboard.press('Enter');
  await page.locator('#message-m0350 .report-body').waitFor();
  await step('ArrowUp', 349);
  await step('ArrowUp', 348);
  await step('ArrowDown', 349);
  if (direct) {
    await step('ArrowLeft', 349);
    await step('ArrowUp', 348);
    assert.ok(await page.locator('#message-m0348 .message-link:focus').count());
  }
  await page.screenshot({path:path.join(shots,`message-keyboard-${name}.png`), animations:'disabled'});
  assert.equal(await composer.inputValue(), 'Keep my draft');
  await composer.fill('');
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:path.join(shots,`thread-history-${name}.png`)});
  await page.reload();
  await page.locator('#message-m0356').waitFor();
  if (name === 'tablet') await page.emulateMedia({ colorScheme: 'dark' });
  if (name === 'desktop') await page.keyboard.press('Control+k');
  else await page.getByRole('button', { name: 'Find in thread' }).click();
  const search = page.getByRole('searchbox', { name: 'Find in thread' });
  const current = page.locator('[data-find-match]');
  const expectHit = async id => {
    await page.locator('#message-' + id + '[data-find-match]').waitFor();
    assert.equal(await current.count(), 1);
  };
  await search.waitFor();
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await search.fill('keyboard');
  await expectHit('m0350');
  assert.equal(await page.locator('.find-info [role=status]').innerText(), '1 of 3');
  const context = page.locator('.find-context');
  if (name === 'phone') await context.locator('time').waitFor();
  else await context.locator('mark').waitFor();
  assert.ok(await context.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await current.locator('.report-body').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-find-match]').getBoundingClientRect().top > document.querySelector('.topbar').getBoundingClientRect().bottom);
  const shot = path.join(shots, `${name}-find.png`);
  await page.screenshot({ path: shot });
  console.log(shot);
  const openMatches = page.getByRole('button', { name: 'View matches' });
  const matchDialog = page.getByRole('dialog', { name: 'Thread matches' });
  const result = matchDialog.locator('.thread-match-row');
  await openMatches.click();
  await matchDialog.waitFor();
  assert.equal(await result.count(), 3);
  assert.equal(await result.first().getAttribute('aria-current'), 'true');
  assert.equal(await matchDialog.locator('mark').count(), 3);
  assert.equal(await matchDialog.locator('.match-day').count(), 1);
  await page.screenshot({ path: path.join(shots, name + '-matches.png'), animations: 'disabled' });
  const sources = matchDialog.getByRole('group', {name:'Filter results by source'});
  await sources.getByRole('button',{name:'Report 1'}).click();
  assert.equal(await result.count(), 1);
  assert.equal(await result.first().getAttribute('aria-current'), 'true');
  await sources.getByRole('button',{name:'Terminal 1'}).click();
  assert.equal(await result.count(), 1);
  assert.equal(await matchDialog.locator('[aria-current]').count(), 0);
  await page.keyboard.press('Escape');
  await matchDialog.waitFor({ state:'detached' });
  await expectHit('m0350');
  await openMatches.click();
  await matchDialog.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  assert.ok(await result.last().evaluate(el => el === document.activeElement));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expectHit('m0347');
  assert.ok(await openMatches.evaluate(el => el === document.activeElement));
  await openMatches.click();
  await matchDialog.waitFor();
  assert.equal(await result.nth(1).getAttribute('aria-current'), 'true');
  await page.keyboard.press('Escape');
  await matchDialog.waitFor({ state: 'detached' });
  await expectHit('m0347');
  await page.getByRole('button', { name: 'Newer match' }).click();
  await expectHit('m0350');
  await search.press('Enter');
  await expectHit('m0347');
  await search.press('Shift+Enter');
  await expectHit('m0350');
  await page.getByRole('button', { name: 'Older match' }).click();
  await expectHit('m0347');
  await page.getByRole('button', { name: 'Newer match' }).click();
  await expectHit('m0350');
  await search.fill('report[1].txt');
  await expectHit('m0284');
  await search.fill('keep the search field');
  await page.locator('[data-question-id=q-pending][data-find-match]').waitFor();
  await search.fill('unique line in log');
  await expectHit('m0290');
  await page.waitForFunction(() => {
    const range = window.CSS.highlights?.get('thread-hit')?.values().next().value;
    if (!range) return !window.CSS.highlights;
    const r = range.getBoundingClientRect();
    return r.top > document.querySelector('.topbar').getBoundingClientRect().bottom && r.bottom < document.querySelector('.composer-wrap').getBoundingClientRect().top;
  });
  await search.fill('Message');
  await openMatches.click();
  await matchDialog.waitFor();
  assert.equal(await result.count(), 30);
  await matchDialog.getByRole('button', { name: 'Older', exact: true }).click();
  assert.equal(await result.count(), 30);
  const pickAgent = sources.getByRole('button', { name:/^Agent / });
  await pickAgent.click();
  assert.equal(await result.count(), 30);
  assert.ok((await result.locator('.match-origin').allInnerTexts()).every(label => label.includes('Agent')));
  await matchDialog.getByRole('button', {name:'Older', exact:true}).click();
  assert.ok((await result.count()) > 0 && (await result.count()) < 30);
  await page.screenshot({ path: path.join(shots, name + '-match-filtered.png'), animations: 'disabled' });
  const selectedNumber = Number((await result.last().locator('.match-context').innerText()).split(' ').at(-1));
  await result.last().click();
  await expectHit(mid(selectedNumber));
  await openMatches.click();
  const active = matchDialog.locator('[aria-current=true]');
  await active.waitFor();
  await page.waitForFunction(() => {
    const item = document.querySelector('.thread-match-row[aria-current=true]');
    return item && item.offsetTop >= item.parentElement.scrollTop &&
      item.offsetTop + item.offsetHeight <= item.parentElement.scrollTop + item.parentElement.clientHeight + 1;
  });
  await page.screenshot({ path: path.join(shots, name + '-match-page.png'), animations: 'disabled' });
  const visible = await result.evaluateAll(rows => {
    const list = rows[0].parentElement.getBoundingClientRect();
    const header = rows[0].parentElement.querySelector('.match-day').clientHeight;
    return rows.filter(row => {
      const r = row.getBoundingClientRect();
      return r.top >= list.top + header - 1 && r.bottom <= list.bottom + 1;
    }).length;
  });
  console.log(name, visible, 'full matches visible');
  await matchDialog.getByRole('button', { name: 'Newer', exact: true }).click();
  await matchDialog.getByRole('button', { name: 'Close matches' }).click();
  await search.fill('earlier page');
  await page.getByText('No matches loaded').waitFor();
  await page.getByRole('button', { name: 'Load earlier', exact: true }).click();
  await expectHit('m0212');
  assert.equal(await page.locator('#message-m0157').count(), 1);
  assert.equal(await page.locator('#message-m0156').count(), 0, 'one page per request');
  assert.ok(!page.url().includes('earlier'));
  await search.fill('keyboard');
  await expectHit('m0350');
  assert.equal(await page.locator('.find-info [role=status]').innerText(), '1 of 4');
  await page.getByRole('button', { name: 'Clear search' }).click();
  assert.equal(await current.count(), 0);
  assert.equal(await search.inputValue(), '');
  await search.press('Escape');
  await search.waitFor({ state: 'detached' });
  assert.ok(await page.getByRole('button', { name: 'Find in thread' }).evaluate(el => el === document.activeElement));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow');
  // Navigation never creates another row or covers the last message.
  if (name === 'phone') await page.emulateMedia({ reducedMotion: 'reduce' });
  const refresh = async changes => {
    pending = changes;
    await page.evaluate(async () => (await import('/src/lib/store.ts')).refreshThread('thread'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const latest = page.getByRole('button', { name: 'Jump to latest', exact: true });
  const checkComposer = async () => {
    assert.equal(await page.getByRole('button', { name: 'Back to reading' }).count(), 0);
    assert.ok(await page.locator('.composer').evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const buttons = el.querySelectorAll('.thread-jump button');
      return el.scrollWidth <= el.clientWidth && [...buttons].every(button => {
        const r = button.getBoundingClientRect();
        return r.top >= bounds.top && r.bottom <= bounds.bottom && r.width >= 44 && r.height >= 44;
      });
    }));
    return (await page.locator('.composer-wrap').boundingBox()).height;
  };
  const anchor = page.locator('#message-m0334');
  const y = locator => locator.evaluate(el => el.getBoundingClientRect().top);
  const capture = async state => {
    const file = path.join(shots, name + '-' + state + '.png');
    await page.screenshot({ path: file });
    console.log(file);
  };
  // The header shrinks on leaving search. Wait until scroll margins match it.
  await page.waitForFunction(() => parseInt(document.documentElement.style.getPropertyValue('--topbar-h')) === document.querySelector('.topbar').offsetHeight);
  await anchor.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await latest.waitFor();
  const composerHeight = await checkComposer();
  await refresh([{ id: mid(356), deleted: true }]);
  await latest.waitFor();
  const update = i => ({ ...messages[356], id: mid(i), body: i === 357 ? 'The inbox changes are live.' : 'I also checked the layout on a small phone.', created_at: at(i*30) });
  await refresh([update(357), update(358)]);
  await page.getByRole('button', { name: 'Read 2 new messages from the start' }).waitFor();
  await refresh([{ id: mid(358), deleted: true }]);
  await capture('new');
  await page.getByRole('button', { name: 'Read 1 new message' }).click();
  await latest.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.documentElement.scrollHeight - scrollY - innerHeight < 2);
  await refresh([update(359)]);
  await page.locator('#message-m0359').waitFor();
  await capture('latest');
  assert.equal(await checkComposer(), composerHeight);
  assert.equal(await page.locator('.thread-jump').count(), 0);
  const next = page.locator('#message-m0335');
  const scrollUp = async () => {
    await next.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await latest.waitFor();
  };
  // Losing the first row changes the destination. A denser thread may
  // fit the entire burst on a tall screen.
  await scrollUp();
  const batch = [
    'Superseded report', 'The new inbox layout is ready for review.',
    'The search field stays in view when the keyboard opens.',
    'I moved the unread count beside each title.',
    'On a small phone, longer titles take two lines.',
    'Can I see the tablet version?', 'Yes, I’ve attached it to the design review.',
    'How does the layout change in landscape?', 'The conversation and the list fit side by side.',
    'Can you test the same layout in dark mode?', 'I checked contrast and focus rings in both themes.',
    'The new controls stay inside the screen at 320 pixels.',
    'I also checked long project names.', 'What about the keyboard shortcuts?',
    'All of them still work.', 'Ready to ship.',
  ].map((body, i) => ({ ...update(360 + i), body, sender: [5,7,9,13].includes(i) ? 'user' : 'agent' }));
  await refresh(batch);
  const arrivals = n => page.getByRole('button', { name: 'Read ' + n + ' new messages from the start' });
  await arrivals(16).waitFor();
  await refresh([{ id: mid(360), deleted: true }]);
  await arrivals(15).waitFor();
  assert.equal(await checkComposer(), composerHeight);
  await capture('burst');
  if (name === 'phone') {
    await page.setViewportSize({width: 320, height: 640});
    assert.equal(await checkComposer(), composerHeight);
    await capture('burst-small');
    await page.setViewportSize({width, height});
  }
  await arrivals(15).click();
  const firstNew = page.locator('#message-m0361:focus');
  await firstNew.waitFor();
  const end = () => page.evaluate(() => document.documentElement.scrollHeight - scrollY - innerHeight < 2);
  const header = await page.locator('.topbar').evaluate(el => el.getBoundingClientRect().bottom);
  const firstY = await y(firstNew);
  assert.ok(firstY >= header - 1 && (Math.abs(firstY - header - 12) < 2 || await end()), 'first new row clears header');
  await capture('first-new');
  if (!await end()) await latest.click();
  await page.waitForFunction(() => document.documentElement.scrollHeight - scrollY - innerHeight < 2);
  await latest.waitFor({ state: 'detached' });
  await scrollUp();
  await latest.click();
  await page.waitForFunction(() => document.documentElement.scrollHeight - scrollY - innerHeight < 2);
  assert.equal(await checkComposer(), composerHeight);
  await scrollUp();
  const incoming = { ...question('q-new', 375, 'pending'), prompt: 'Should I send the release notes?' };
  currentQuestions = [...questions, incoming];
  await refresh([update(376), update(377)]);
  await arrivals(3).press('Enter');
  await page.locator('[data-question-id="q-new"]:focus').waitFor();
  await scrollUp();
  currentQuestions = questions;
  await refresh([]);
  // The oldest pending question lives above the first loaded page.
  const single = page.getByRole('button', { name: 'Jump to pending question' });
  const group = page.getByRole('button', { name: 'View 3 pending questions' });
  const card = id => page.locator(`[data-question-id="${id}"]`);
  const focused = async id => {
    await page.waitForFunction(id => document.activeElement?.dataset.questionId === id, id);
    assert.ok((await y(card(id))) >= await page.locator('.topbar').evaluate(el => el.getBoundingClientRect().bottom) - 1);
  };
  await single.click();
  await focused('q-pending');
  await card('q-pending').getByRole('radio', { name: 'Yes' }).click();
  const design = { ...question('q-design', 344, 'pending'), prompt: 'Which layout should we use for the tablet?', options: [{label:'Two columns'}, {label:'One column'}], expires_at: new Date(Date.now() + 90000).toISOString() };
  const review = { ...question('q-review', 346, 'pending'), prompt: 'Should I include the new icons in the release?' };
  const expired = { ...question('q-expired', 343, 'pending'), expires_at: new Date(Date.now() - 60000).toISOString() };
  currentQuestions = [...questions, design, review, expired];
  await refresh([]);
  await group.locator('.question-countdown').waitFor();
  await group.click();
  const dialog = page.getByRole('dialog', { name: 'Pending questions' });
  await dialog.getByText('Draft', { exact: true }).waitFor();
  assert.equal(await dialog.locator('.question-choice').count(), 3);
  await capture('questions');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await group.focus();
  await group.press('Enter');
  await dialog.getByText(design.prompt).click();
  await focused(design.id);
  await capture('jump');
  await group.click();
  currentQuestions = questions;
  await refresh([]);
  await dialog.locator('.question-choice').filter({ hasText: 'Draft' }).click();
  await focused('q-pending');
  assert.equal(await card('q-pending').getByRole('radio').getAttribute('aria-checked'), 'true');
  currentQuestions = [questions[0]];
  await refresh([]);
  await single.waitFor({ state: 'detached' });

  // Question history includes answers from unloaded pages. Browsing it
  // must not send a reply or fetch the three intervening message pages.
  const launch = { ...question('q-launch', 23, 'answered'), prompt: 'Which version should we release?',
    answer: { selected: ['The compact version'], text: 'Keep the larger buttons on touchscreens.' } };
  currentQuestions = [
    launch,
    { ...question('q-nav', 32, 'answered'), prompt: 'Should the sidebar stay open when you switch threads?', answer: { selected: ['Yes'] } },
    { ...question('q-scope', 51, 'dismissed'), prompt: 'Should I update the public landing page too?' },
    { ...expired, prompt: 'Do you still need the earlier draft?' },
    { ...question('q-sizes', 170, 'answered'), prompt: 'Which sizes should I test before shipping?', multi_select: true,
      options: [
        { label: 'Phone' }, { label: 'Tablet', description: 'Check the split view in landscape.' }, { label: 'Desktop' },
        { label: 'Small phone, 320px' }, { label: 'Ultrawide', description: 'Try two windows side by side.' },
      ], answer: { selected: ['Phone', 'Tablet', 'Desktop', 'Small phone, 320px'] } },
    { ...question('q-inbox', 280, 'answered'), prompt: 'Would you like me to group the starred threads?', answer: { selected: ['Group them'], text: 'Keep the unread count visible.' } },
    review,
  ];
  await page.emulateMedia({ colorScheme: name === 'tablet' ? 'dark' : 'light' });
  await page.reload();
  await single.waitFor();
  assert.equal(await card(launch.id).count(), 0);
  const requests = [];
  page.on('request', req => {
    if (req.method() !== 'GET' || new URL(req.url()).searchParams.has('before')) requests.push(req.url());
  });
  const history = page.getByRole('dialog', { name: 'Questions and answers' });
  const openHistory = async () => {
    await page.getByRole('button', { name: 'Thread options' }).click();
    await page.getByRole('button', { name: 'Questions and answers' }).click();
    await history.waitFor();
  };
  // Search includes questions beyond the first batch of rendered rows.
  const example = currentQuestions;
  currentQuestions = [...Array.from({ length: 493 }, (_, i) => ({
    ...question('older-' + i, -500 + i, 'answered'), prompt: 'Review iteration ' + i + ' before shipping?',
  })), ...example];
  await refresh([]);
  await openHistory();
  await history.getByText('Latest 500 questions').waitFor();
  assert.equal(await history.locator('.history-question').count(), 30);
  await history.getByRole('button', { name: 'Show 30 more' }).press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.history-question')[30] === document.activeElement);
  await history.getByRole('searchbox').fill('iteration 0 ');
  await history.getByText('1 question · From the latest 500').waitFor();
  assert.match(await history.locator('.history-question').innerText(), /iteration 0 /);
  await history.getByRole('button', { name: 'Close question history' }).click();
  currentQuestions = example;
  await refresh([]);
  await openHistory();
  const results = history.locator('.history-question');
  const field = history.getByRole('searchbox');
  const choose = label => history.getByRole('button', { name: label, exact: true }).click();
  assert.equal(await results.count(), 7);
  assert.match(await results.first().innerText(), /new icons/);
  assert.equal(await results.locator('.history-answer').first().textContent(), 'Keep the unread count visible.');
  assert.deepEqual(await results.filter({ hasText: 'Which sizes' }).locator('.history-selected > span').allTextContents(),
    ['Phone', 'Tablet', 'Desktop', '+1']);
  await capture('history');
  await choose('Closed');
  assert.equal(await results.count(), 2);
  await history.getByText('Expired', { exact: false }).waitFor();
  await choose('Pending');
  assert.equal(await results.count(), 1);
  await choose('Answered');
  await field.fill('Tablet');
  assert.equal(await results.count(), 1);
  assert.equal(await results.locator('mark').innerText(), 'Tablet');
  await field.press('Escape');
  assert.equal(await field.inputValue(), '');
  assert.equal(await results.count(), 4);
  await field.fill('320px');
  assert.equal(await results.count(), 1);
  assert.equal(await results.locator('.history-selected mark').innerText(), '320px');
  assert.equal(await results.locator('.history-selected bdi').last().innerText(), 'Small phone, 320px');
  await field.fill('split view');
  assert.equal(await results.count(), 1);
  assert.match(await results.locator('.history-option').innerText(), /Selected choice/);
  assert.equal(await results.locator('.history-option mark').innerText(), 'split view');
  await capture('history-selected');
  await field.fill('two windows');
  assert.equal(await results.count(), 1);
  assert.match(await results.locator('.history-option').innerText(), /Other choice/);
  assert.equal(await results.locator('.history-option mark').innerText(), 'two windows');
  assert.doesNotMatch(await results.locator('.history-selected').innerText(), /Ultrawide/);
  assert.ok(await results.evaluate(el => el.scrollWidth <= el.clientWidth));
  await capture('history-alternative');
  await field.fill('touchscreens');
  if (name === 'phone') await page.setViewportSize({ width: 320, height: 380 });
  await history.getByText('1 question', { exact: true }).waitFor();
  assert.ok(await history.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1));
  await capture('history-search');
  assert.ok(!page.url().includes('touchscreens'));
  if (name === 'phone') await page.setViewportSize({ width, height });
  await field.press('ArrowDown');
  await page.keyboard.press('Enter');
  await focused(launch.id);
  assert.match(await card(launch.id).innerText(), /The compact version/);
  await capture('history-jump');
  assert.deepEqual(requests, []);
  await openHistory();
  await choose('Pending');
  currentQuestions = currentQuestions.map(q => q === review ? { ...review, status: 'cancelled' } : q);
  await refresh([]);
  await history.getByText('No pending questions').waitFor();
  await choose('Show all questions');
  await history.getByText('Withdrawn', { exact: false }).waitFor();
  await page.keyboard.press('Escape');
  await history.waitFor({ state: 'detached' });
  for (const oldest of [157, 57, 0]) {
    await page.getByRole('button', { name: 'Load earlier messages' }).click();
    await page.locator('#message-' + mid(oldest)).waitFor();
  }
  order = await layout(page);
  assert.equal(await card(launch.id).count(), 1);
  assert.ok(pos('m0023') < pos('q:q-launch') && pos('q:q-launch') < pos('m0024'));
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log(`PASS thread history: each page lands under the button, questions wait for their page; screenshots in ${shots}`);
} finally {
 await browser.close();await server.close();
}
