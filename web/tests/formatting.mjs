import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatMarkdown } from '../src/lib/formatting.ts';

function apply(text, selection, format) {
  const { from, to, insert, start, end } = formatMarkdown(text, selection.start, selection.end, format);
  return { text: text.slice(0, from) + insert + text.slice(to), start, end };
}

describe('reply formatting', () => {
  it('keeps emoji and surrounding whitespace outside the emphasis', () => {
    const text = '☀️  hello  there';
    const change = apply(text, { start: 2, end: 11 }, 'bold');
    assert.equal(change.text, '☀️  **hello**  there');
    assert.equal(change.text.slice(change.start, change.end), 'hello');
    assert.equal(apply(change.text, change, 'bold').text, text);
  });

  it('can remove a selected pair of markers', () => {
    assert.equal(apply('_tablet_', { start: 0, end: 8 }, 'italic').text, 'tablet');
  });

  it('leaves the cursor between empty delimiters', () => {
    assert.deepEqual(apply('', { start: 0, end: 0 }, 'bold'), { text: '****', start: 2, end: 2 });
    assert.deepEqual(apply('', { start: 0, end: 0 }, 'bullet'), { text: '- ', start: 2, end: 2 });
  });

  it('changes whole selected lines and leaves the next paragraph intact', () => {
    const text = 'A\nB\n\nC\nD';
    const result = apply(text, { start: 2, end: 7 }, 'bullet');
    assert.equal(result.text, 'A\n- B\n\n- C\nD');
    assert.equal(apply(result.text, result, 'bullet').text, text);
  });

  it('quotes mixed lines only once and preserves text direction', () => {
    assert.equal(apply('> Hello\nمرحبا', { start: 1, end: 10 }, 'quote').text, '> Hello\n> مرحبا');
  });

  it('pads inline code containing a backtick at either edge', () => {
    const text = '`hi`';
    const result = apply(text, { start: 0, end: 4 }, 'code');
    assert.equal(result.text, '`` `hi` ``');
    assert.equal(apply(result.text, result, 'code').text, text);
  });

  it('fences multiline snippets outside their longest run of backticks', () => {
    const text = 'Here\n```js\nfoo()\n```';
    const result = apply(text, { start: 5, end: text.length }, 'code');
    assert.equal(result.text, 'Here\n````\n```js\nfoo()\n```\n````');
    assert.equal(apply(result.text, result, 'block').text, text);
  });

  it('keeps a collapsed caret within a list item', () => {
    const item = apply('Tablet', { start: 3, end: 3 }, 'bullet');
    assert.deepEqual(item, { text: '- Tablet', start: 5, end: 5 });
    assert.deepEqual(apply(item.text, item, 'bullet'), { text: 'Tablet', start: 3, end: 3 });
  });

  it('toggles code around the cursor without replacing its line', () => {
    const text = 'First\nnext\nlast';
    const change = apply(text, { start: 8, end: 8 }, 'block');
    assert.deepEqual(change, { text: 'First\n```\nnext\n```\nlast', start: 12, end: 12 });
    assert.deepEqual(apply(change.text, change, 'block'), { text, start: 8, end: 8 });
  });

  it('distinguishes nested fences from the end of a block', () => {
    const text = '````md\n```\nx\n```\n`````';
    assert.deepEqual(apply(text, { start: 11, end: 11 }, 'block'), { text: '```\nx\n```', start: 4, end: 4 });
  });
});
