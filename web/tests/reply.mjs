import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readReplies, storeReply } from "../src/lib/replyStorage.ts";
import { linkedQuote, replySummary, retryState } from '../src/lib/reply.ts';
import { imageQuote, quotedImage, quoteLine } from '../src/lib/messageQuote.ts';

describe('reply excerpts', () => {
  it('keeps image quotes on one line, preserving the position and file extension', () => {
    const image = { filename: 'A\n  B screenshot.png', width: 1200, height: 640 };
    assert.equal(imageQuote(image, 1), 'Image 2 · A B screenshot.png');
    image.filename = '🌱'.repeat(78) + '.png';
    const quote = imageQuote(image, 2, { x: 0, y: 639 });
    assert.equal(quote, 'Image 3 · ' + '🌱'.repeat(38) + '…' + '🌱'.repeat(17) + '.png · (0, 639) px from top left · 1200 × 640');
  });
  it('matches a quoted image only in its original slot, with its own dimensions', () => {
    const image = { filename: 'page.png', kind: 'image', width: 44, height: 70 };
    const items = [image, { ...image, kind: 'file' }, { ...image, height: 45 }];
    const point = { x: 0, y: 44 };
    const quote = imageQuote(items[2], 1, point);
    assert.equal(quotedImage(quote, items).item, items[2]);
    assert.deepEqual(quotedImage(quote, items).point, point);
    assert.equal(quotedImage(imageQuote(image, 0), items).item, image);
    assert.equal(quotedImage(quote, items.slice(1)), undefined);
    assert.equal(quotedImage(quote, items.reverse()), undefined);
    assert.equal(quotedImage(imageQuote(image, 1, { x: 0, y: 70 }), items), undefined);
    assert.equal(quotedImage(quote + ' edited', items), undefined);
  });
  it('keeps a folded report quote short without splitting surrogate pairs', () => {
    assert.equal(quoteLine('  Ready.\n   All tests pass.  '), 'Ready. All tests pass.');
    assert.equal(quoteLine('🌱'.repeat(120)), '🌱'.repeat(120));
    assert.equal(quoteLine('🌱'.repeat(121)), '🌱'.repeat(119) + '…');
    assert.equal(quoteLine('a'.repeat(118) + ' ' + 'b'.repeat(100000)), 'a'.repeat(118) + '…');
  });
});

describe('failed message recovery', () => {
  const routing = { route: 'agent', delivery: 'after_turn' };
  const files = [{ key: '1', id: 'first', name: 'result.txt' }, { key: '2', id: 'second', name: 'notes.txt' }];
  const uploads = files.map(({key, id, name}) => ({key, attachment: {id}, file: {name}}));
  const failed = { body: 'Hello', target: 'session-1', routing, files };
  const compare = (text, items, target = 'session-1', mode = routing) => retryState(failed, target, mode, text, items);
  it('permits one-tap retry only when the outgoing contents are unchanged', () => {
    assert.equal(compare('  Hello\n', uploads), 'same');
    assert.equal(compare('Hello!', uploads), 'edited');
    assert.equal(compare('Hello', uploads.slice().reverse()), 'edited');
    assert.equal(compare('Hello', [...uploads, { key: '3', attachment: null }]), 'edited');
  });
  it('checks the original target, recipient and timing even if the text is also different', () => {
    assert.equal(compare('Hi', uploads, 'session-2'), 'recipient');
    assert.equal(compare('Hi', uploads, 'session-1', { ...routing, route: 'eagent' }), 'recipient');
    assert.equal(compare('Hi', uploads, 'session-1', { ...routing, delivery: 'interrupt' }), 'recipient');
    assert.equal(retryState(failed, failed.target, undefined, 'Hello', uploads), 'recipient');
  });
  it('compares source IDs even when both excerpts are identical', () => {
    const attempt = { ...failed, replyTo: 'old' };
    assert.equal(retryState(attempt, failed.target, routing, 'Hello', uploads, 'old'), 'same');
    assert.equal(retryState(attempt, failed.target, routing, 'Hello', uploads, 'new'), 'edited');
    assert.equal(retryState(attempt, failed.target, routing, 'Hello', uploads), 'edited');
  });
  it('blocks retry after removal, expiration or reupload', () => {
    assert.equal(compare('Hello', uploads.slice(1)), 'missing-file');
    for (const attachment of [null, {id: 'replacement'}]) {
      assert.equal(compare('Hi', [{...uploads[0], attachment}, uploads[1]]), 'missing-file');
    }
  });
  it('bounds long excerpts without splitting surrogate pairs and counts attached files', () => {
    assert.equal(replySummary('🌟'.repeat(400), uploads), '2 files · ' + '🌟'.repeat(320));
    assert.equal(replySummary('', uploads.slice(0, 1)), 'result.txt');
  });
});

describe('linked quotes', () => {
  const source = { quote: 'How fast?', replyTo: 'abc' };
  const body = '> How fast?\n\nAbout 20 ms';
  const sent = { body, id: 'def', origin: 'session', format: 'markdown', sender: 'user', meta: { 'finalechat.reply_to': 'abc' } };
  it('only links explicit session replies with a safe source and the generated quote prefix', () => {
    assert.deepEqual(linkedQuote(sent), source);
    assert.deepEqual(linkedQuote({ ...sent, body: '> How fast?' }), source);
    for (const patch of [{ meta: {} }, { sender: 'agent' }, { origin: 'token' }, { id: 'abc' },
      { body: 'Just a message' }, { body: '> Hello\n> again' }, { format: 'text' },
      { meta: { 'finalechat.reply_to': '../other' } }]) {
      assert.equal(linkedQuote({ ...sent, ...patch }), undefined);
    }
  });
  it('restores links only with their matching text, account, and thread', t => {
    const data = new Map();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      get length() { return data.size; }, key: index => [...data.keys()][index],
      getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key),
    } });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else delete globalThis.localStorage;
    });
    storeReply('me', 'here', body, source);
    storeReply('me', 'elsewhere', body);
    storeReply('other', 'here', body);
    assert.deepEqual([...readReplies('me').quotes], [['here', source]]);
    assert.equal(readReplies('other').quotes.size, 0);
    data.set('fc.draft.reply.me.here', 'Changed');
    assert.equal(readReplies('me').quotes.size, 0);
    data.set('fc.draft.quote.me.here', 'bad');
    assert.equal(readReplies('me').replies.get('here'), 'Changed');
    assert.equal(readReplies('me').replies.get('elsewhere'), body);
    storeReply('me', 'here', '');
    assert.equal(data.has('fc.draft.quote.me.here'), false);
  });
});
