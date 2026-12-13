import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { replySummary, retryState } from '../src/lib/reply.ts';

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
