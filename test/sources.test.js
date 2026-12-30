import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { convert, writeExport } from '../src/index.js';
import { parseGitHubSource } from '../src/sources/github.js';
import { convertOne, skillText, workspace, write } from './helpers.js';

const windows = process.platform === 'win32';

test('GitHub sources: accepted forms', () => {
  const at = (path, ref = null) => ({ owner: 'o', repo: 'r', path, ref });
  assert.deepEqual(parseGitHubSource('o/r'), at(''));
  assert.deepEqual(parseGitHubSource('github:o/r'), at(''));
  assert.deepEqual(parseGitHubSource('o/r/skills/a@v1.2'), at('skills/a', 'v1.2'));
  assert.deepEqual(parseGitHubSource('o/r@feature/x'), at('', 'feature/x'));
  assert.deepEqual(parseGitHubSource('https://github.com/o/r.git'), at(''));
  assert.deepEqual(parseGitHubSource('https://github.com/o/r/tree/main/skills/a'), at('skills/a', 'main'));
  assert.deepEqual(parseGitHubSource('https://github.com/o/r/blob/main/skills/a/SKILL.md'), at('skills/a', 'main'));
});

test('GitHub sources: anything else is refused', () => {
  for (const input of ['o', '../x', '-o/r', 'https://evil.example/o/r', 'https://github.com@evil.example/o/r', 'https://user:pw@github.com/o/r', 'http://github.com/o/r', 'file:///etc', 'ext::sh -c id']) assert.equal(parseGitHubSource(input), null, input);
  for (const input of ['o/r@--upload-pack=x', 'o/r@a..b', 'o/r/../../x', 'o/r@$(id)']) assert.throws(() => parseGitHubSource(input), input);
});

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

async function repository(t, files) {
  const dir = await write(path.join(await workspace(t), 'repo'), files);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  return { dir, options: { git: { url: pathToFileURL(dir).href, protocol: 'file' } } };
}

test('a Git commit converts like the same files on disk, and is recorded', async t => {
  const { dir, options } = await repository(t, { LICENSE: 'All rights reserved', 'skills/a/SKILL.md': skillText('x', '', 'a'), 'skills/a/run.sh': 'echo', 'other/SKILL.md': skillText('y', '', 'other') });
  const { report, outputs } = await convert('o/r/skills', options);
  assert.deepEqual(report.source, { type: 'github', repository: 'o/r', commit: git(dir, 'rev-parse', 'HEAD'), path: 'skills', requestedRef: null, pinned: false });
  assert.deepEqual(report.skills.map(s => s.name), ['a']);
  // The license is outside the requested folder and still applies.
  assert.equal(report.skills[0].license.restricted, true);
  assert.equal(outputs[0].files.find(f => f.path === 'run.sh').executable, !windows);

  const local = await convert(path.join(dir, 'skills'));
  assert.deepEqual(local.outputs[0].files.filter(f => f.path !== 'LICENSE').map(f => f.sha256), outputs[0].files.filter(f => f.path !== 'LICENSE').map(f => f.sha256));
});

test('a full commit id pins the source, also after the branch has moved', async t => {
  const { dir, options } = await repository(t, { 'a/SKILL.md': skillText('first', '', 'a') });
  const commit = git(dir, 'rev-parse', 'HEAD');
  await write(dir, { 'a/SKILL.md': skillText('second', '', 'a') });
  git(dir, 'commit', '-qam', 'two');
  git(dir, 'config', 'uploadpack.allowReachableSHA1InWant', 'true');
  const { report, outputs } = await convert('o/r@' + commit, options);
  assert.equal(report.source.pinned, true);
  assert.match(outputs[0].files[0].data.toString(), /first/);
});

test('repository hooks, filters and symlinks have no effect', async t => {
  const { dir, options } = await repository(t, { 'a/SKILL.md': skillText('x', '', 'a'), 'b/SKILL.md': skillText('x', '', 'b'), '.gitattributes': '* filter=evil' });
  // Straight into the index, so that no permission to create symlinks is needed.
  await write(dir, { '../target': '/etc/passwd' });
  const target = git(dir, 'hash-object', '-w', '--no-filters', '../target');
  git(dir, 'update-index', '--add', '--cacheinfo', `120000,${target},b/link`);
  git(dir, 'commit', '-qm', 'link');
  assert.match(git(dir, 'ls-tree', 'HEAD', 'b/link'), /^120000 /);
  const { report } = await convert('o/r', options);
  assert.deepEqual(report.skills.map(s => s.name), ['a']);
  assert.match(report.failures[0].error, /Symbolic links/);
});

test('fetch problems are explained', async t => {
  const { options } = await repository(t, { 'a/SKILL.md': skillText() });
  await assert.rejects(convert('o/r@missing', options), /Could not fetch o\/r@missing/);
  await assert.rejects(convert('o/r/nowhere', options), /No folder "nowhere"/);
  await assert.rejects(convert('no-such-folder'), /Source not found/);
  // Only https is allowed unless a test says otherwise.
  await assert.rejects(convert('o/r', { git: { url: options.git.url } }), /Could not fetch/);
});

test('local symlinks are refused, at the source and inside a skill', async t => {
  const dir = await write(await workspace(t), { 'demo/SKILL.md': skillText() });
  try { await fs.symlink(path.join(dir, 'demo'), path.join(dir, 'alias')); } catch (error) {
    // Windows asks for a special permission. Any other reason is a failure.
    if (windows && error.code === 'EPERM') return t.skip('no permission to create symlinks');
    throw error;
  }
  await assert.rejects(convert(path.join(dir, 'alias')), /symbolic link/);
  await fs.symlink('/etc/passwd', path.join(dir, 'demo/link'));
  assert.match((await convert(path.join(dir, 'demo'))).report.failures[0].error, /Symbolic links/);
});

test('oversized skills and invalid text are refused', async t => {
  await assert.rejects(convertOne(t, Object.fromEntries([['SKILL.md', skillText()], ...Array.from({ length: 1000 }, (_, i) => [`f/${i}`, ''])])), /1001 files; the limit is 1000/);
  await assert.rejects(convertOne(t, { 'SKILL.md': Buffer.from([0xff, 0xfe, 0x00]) }), /not valid UTF-8/);
});

test('an export never overwrites, never overlaps the source and leaves nothing behind', async t => {
  const dir = await write(await workspace(t), { 'src/demo/SKILL.md': skillText(), 'src/demo/s.sh': 'echo' });
  const source = path.join(dir, 'src');
  const result = await convert(source);
  const put = (to, from = source) => writeExport(result, path.join(dir, to), { sourcePath: from });
  await assert.rejects(put('src/out'), /overlap/);
  await assert.rejects(put('src'), /overlap/);
  await assert.rejects(put('src/out', path.join(source, 'demo/SKILL.md')).then(() => put('src/demo/out', path.join(source, 'demo/SKILL.md'))), /overlap/);
  await assert.rejects(put('none/out'), /does not exist/);
  await put('out');
  await assert.rejects(put('out'), /already exists/);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['out', 'src']);
  if (!windows) assert.equal((await fs.stat(path.join(dir, 'out/universal/demo/s.sh'))).mode & 0o7777, 0o755);
});

test('hostile text is handled in reasonable time', async t => {
  const start = performance.now();
  const repeated = ['AskUserQuestion ', '`Task(` ', '$ARGUMENTS $1 ', '.claude/a ', '/demo **x** ', '!`x` ', '[a](b/c) ', '[a](../b/c) ', '/a', 'a-', '`', '```\n', '\n', ' ', 'curl ', 'model '];
  for (const part of repeated) {
    // Near the limit of 1 MiB, in SKILL.md and in a bundled document.
    const text = part.repeat(Math.floor(1_000_000 / part.length)) + 'x';
    await convertOne(t, { 'SKILL.md': skillText(text), 'references/a.md': text });
  }
  assert.ok(performance.now() - start < 40_000, `took ${Math.round(performance.now() - start)} ms`);
});
