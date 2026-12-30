import assert from 'node:assert/strict';
import test from 'node:test';
import { checkMetadata, parseSkill, printSkill, slugify } from '../src/format.js';

test('parses multi-line YAML and keeps the body', () => {
  const s = parseSkill('---\nname: example\ndescription: >-\n  Check code\n  and run tests.\nmetadata:\n  owner: me\n---\nBody');
  assert.equal(s.attributes.description, 'Check code and run tests.');
  assert.equal(s.attributes.metadata.owner, 'me');
  assert.equal(s.body, 'Body');
  assert.equal(s.bodyLine, 9);
});

test('accepts a byte order mark and Windows line endings', () => {
  const s = parseSkill('\uFEFF---\r\nname: x\r\ndescription: y\r\n---\r\none\r\ntwo\r\n');
  assert.equal(s.body, 'one\ntwo\n');
});

test('rejects missing, duplicate-key, non-mapping and malformed frontmatter', () => {
  for (const text of ['no frontmatter', '---\nname: a\nname: b\n---\n', '---\n- a\n---\n', '---\nname: [a\n---\n', '---\nname: never closed\n']) assert.throws(() => parseSkill(text), /frontmatter/i, text);
});

test('refuses exponential alias expansion', () => {
  const levels = ['a0: &a0 [x, x]', ...Array.from({ length: 12 }, (_, i) => `a${i + 1}: &a${i + 1} [*a${i}, *a${i}, *a${i}, *a${i}]`)];
  assert.throws(() => parseSkill(`---\nname: x\ndescription: y\n${levels.join('\n')}\n---\n`), /alias/i);
});

test('a __proto__ key does not reach the prototype', () => {
  const { attributes } = parseSkill('---\nname: x\ndescription: y\n__proto__:\n  polluted: yes\n---\n');
  assert.equal({}.polluted, undefined);
  assert.equal(attributes.polluted, undefined);
});

test('keeps the text of numbers as written', () => {
  const { literals } = parseSkill('---\nname: x\ndescription: y\nversion: 1.0\nmetadata:\n  build: 007\n---\n');
  assert.equal(literals.get('version'), '1.0');
  assert.equal(literals.get('metadata').get('build'), '007');
});

test('checkMetadata reports every problem at once', () => {
  const problems = checkMetadata({ name: 'Bad Name', description: '', compatibility: 'x'.repeat(501), metadata: { a: 1 }, extra: 1 }, { folderName: 'other' });
  assert.equal(problems.length, 6);
  assert.deepEqual(checkMetadata({ name: 'ok', description: 'fine' }, { folderName: 'ok' }), []);
});

test('printing and parsing are inverse, including a body that starts with indented code', () => {
  const body = '    indented()\n\ntext\n';
  assert.equal(parseSkill(printSkill({ name: 'x', description: 'a: "b" #c' }, body)).body.replace(/^\n/, ''), body);
});

test('slugify produces valid names', () => {
  assert.equal(slugify('X Money guide'), 'x-money-guide');
  assert.equal(slugify('--Déjà  vu!--'), 'deja-vu');
  assert.equal(slugify('日本'), '');
});
