import assert from 'node:assert/strict';
import test from 'node:test';
import { segment } from '../src/markdown.js';

const kinds = text => segment(text).map(s => [s.kind, s.text]);

test('separates prose from code, links, URLs and comments', () => {
  assert.deepEqual(kinds('Use `x` or [y](z.md) at https://a.b/c. <!-- no -->'), [
    ['text', 'Use '], ['code', '`x`'], ['text', ' or [y'], ['link', '](z.md)'], ['text', ' at '], ['url', 'https://a.b/c.'], ['text', ' '], ['comment', '<!-- no -->']
  ]);
});

test('recognises fences in lists and quotes, and requires a matching close', () => {
  for (const text of ['- item\n\n      ```sh\n      Task(1)\n      ```\n', '> ~~~\n> Task(1)\n> ~~~\n', '````\n```\nTask(1)\n```\n````\n', '```\nnever closed Task(1)\n']) {
    const holder = segment(text).find(s => s.text.includes('Task(1)'));
    assert.equal(holder.kind, 'fence', text);
  }
});

test('a code span may contain backticks and wrap, but not cross a paragraph', () => {
  assert.equal(segment('``a ` b``')[0].content, 'a ` b');
  assert.equal(segment('`a\nb`')[0].kind, 'code');
  assert.equal(segment('`a\n\nb`').every(s => s.kind === 'text'), true);
});

test('reports line numbers', () => {
  const text = 'a\nb\n\n```\nc\n```\n\n`d`\n';
  assert.deepEqual(segment(text, 10).filter(s => s.kind !== 'text').map(s => [s.kind, s.line]), [['fence', 13], ['code', 17]]);
});

test('segments always join back to the input', () => {
  // A fixed seed keeps failures reproducible.
  let seed = 42;
  const random = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const parts = ['`', '``', '```', '~~~', '\n', '\n\n', ' ', 'text', '](', ')', '<!--', '-->', 'https://x.y', '> ', '- ', '    ', '"', 'é', '\t'];
  for (let i = 0; i < 3000; i++) {
    const text = Array.from({ length: random(25) }, () => parts[random(parts.length)]).join('');
    const segments = segment(text);
    assert.equal(segments.map(s => s.text).join(''), text);
    let offset = 0;
    for (const s of segments) {
      assert.equal(s.line, text.slice(0, offset).split('\n').length, JSON.stringify(text));
      offset += s.text.length;
    }
  }
});

test('long hostile input does not backtrack', () => {
  const start = performance.now();
  for (const text of ['`'.repeat(50_000), '`a'.repeat(20_000), ']('.repeat(20_000), '<!--'.repeat(20_000), '> - '.repeat(20_000)]) segment(text);
  assert.ok(performance.now() - start < 5000);
});
