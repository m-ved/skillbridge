// writeExport is a public function, so it cannot assume that its input came from
// convert(). These tests hand it malformed values directly.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { convert, writeExport } from '../src/index.js';
import { isWithin, resolveInside } from '../src/paths.js';
import { example, skillText, workspace, write } from './helpers.js';

const file = (name = 'SKILL.md') => ({ path: name, data: Buffer.from('x'), executable: false });
const entry = changes => ({ target: 'codex', name: 'demo', files: [file()], ...changes });

/** Everything below a folder, so that a stray write anywhere is noticed. */
const listing = async dir => (await fs.readdir(dir, { recursive: true })).sort();

async function refuses(t, outputs, message) {
  const box = await workspace(t);
  // Several levels, so that "../../.." still lands inside the fixture.
  const parent = path.join(box, 'one', 'two', 'three');
  await fs.mkdir(parent, { recursive: true });
  const before = await listing(box);
  await assert.rejects(writeExport({ report: {}, outputs }, path.join(parent, 'out')), message);
  assert.deepEqual(await listing(box), before, 'nothing may be written, inside or outside the output');
}

const TRAVERSAL = ['..', '.', '', '../escape', '../../escape', '../../../escape', 'a/../../../../escape', '/escape', '..\\..\\escape', 'C:\\escape', 'C:escape', 'a\0b'];

for (const value of TRAVERSAL) {
  const label = JSON.stringify(value);
  test(`refuses the target ${label}`, t => refuses(t, [entry({ target: value })], /Cannot write .*target/));
  test(`refuses the skill name ${label}`, t => refuses(t, [entry({ name: value })], /Cannot write .*name/));
  test(`refuses the file path ${label}`, t => refuses(t, [entry({ files: [file(value)] })], /Cannot write .*path/));
}

test('refuses targets that do not exist, including names of its own files and of object members', async t => {
  for (const target of ['conversion-report.json', 'nope', 'Codex', 'constructor', '__proto__']) await refuses(t, [entry({ target })], /Cannot write .*target/);
});

test('refuses names that are not Agent Skills names or are reserved on Windows', async t => {
  for (const name of ['Demo', 'a b', 'a/b', 'x'.repeat(65), 'nul', 'con']) await refuses(t, [entry({ name })], /Cannot write .*name/);
});

test('refuses values of another type', async t => {
  for (const value of [undefined, null, 7, {}, ['..'], { toString: () => 'codex' }]) {
    await refuses(t, [entry({ target: value })], /Cannot write .*target/);
    await refuses(t, [entry({ name: value })], /Cannot write .*name/);
    await refuses(t, [entry({ files: [{ ...file(), path: value }] })], /Cannot write .*path/);
  }
});

test('refuses unusual but dangerous file names', async t => {
  for (const name of ['.git/hooks/pre-commit', 'a/.GIT/config', 'a//b', 'a/', 'nul', 'x.', 'a:stream']) await refuses(t, [entry({ files: [file(name)] })], /Cannot write .*path/);
});

test('one bad entry stops the export before the good ones are written', async t => {
  await refuses(t, [entry(), entry({ name: 'second' }), entry({ name: 'third', files: [file(), file('../../../../escape')] })], /Cannot write/);
});

test('a value cannot change between the check and the write', async t => {
  let reads = 0;
  const shifty = { data: Buffer.from('x'), executable: false, get path() { return reads++ ? '../../../escape' : 'fine.md'; } };
  const box = await workspace(t);
  await fs.mkdir(path.join(box, 'one/two'), { recursive: true });
  await writeExport({ report: {}, outputs: [entry({ files: [shifty] })] }, path.join(box, 'one/two/out')).catch(() => {});
  assert.ok(!(await listing(box)).some(f => f.includes('escape')));
});

test('a skill whose name cannot be a folder everywhere fails alone, not the whole conversion', async t => {
  const dir = await write(await workspace(t), { 'src/nul/SKILL.md': skillText('x', '', 'nul'), 'src/ok/SKILL.md': skillText('x', '', 'ok') });
  const result = await convert(path.join(dir, 'src'));
  assert.deepEqual([result.report.skills.map(s => s.name), result.report.failures.length], [['ok'], 1]);
  await writeExport(result, path.join(dir, 'out'));
});

test('ordinary exports are written as before', async t => {
  const out = await writeExport(await convert(example('claude-code/release-kit'), { targets: ['codex'] }), path.join(await workspace(t), 'out'));
  assert.ok((await listing(out)).includes(path.join('codex', 'ship-release', 'scripts', 'check.sh')));
});

// The second layer, on its own: it has to hold even if the checks above miss something.
test('the write boundary refuses every path that leaves the folder', () => {
  const root = path.resolve('some', 'folder');
  for (const parts of [['..'], ['a', '..', '..', 'x'], ['..', 'folder-2', 'x'], ['..', 'folder'], ['.'], []]) assert.throws(() => resolveInside(root, ...parts), /outside/, parts.join('/'));
  assert.equal(resolveInside(root, 'a', 'b'), path.join(root, 'a', 'b'));
  assert.equal(resolveInside(path.parse(root).root, 'a'), path.join(path.parse(root).root, 'a'));
});

test('a folder does not contain its siblings with the same prefix', () => {
  assert.equal(isWithin(path.resolve('x/ab'), path.resolve('x/a')), false);
  assert.equal(isWithin(path.resolve('x/a/b'), path.resolve('x/a')), true);
  assert.equal(isWithin(path.resolve('x/a'), path.resolve('x/a')), true);
});
