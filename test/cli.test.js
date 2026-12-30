import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { unifiedDiff } from '../src/diff.js';
import { TARGETS, VERSION } from '../src/index.js';
import { example, ROOT, skillText, workspace, write } from './helpers.js';

const cli = (args, cwd = ROOT) => new Promise(resolve => execFile(process.execPath, [path.join(ROOT, 'src/cli.js'), ...args], { cwd }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr })));

test('help, version and targets', async () => {
  const [help, none, version, targets] = await Promise.all([cli(['--help']), cli([]), cli(['--version']), cli(['targets'])]);
  assert.equal(help.stdout, none.stdout);
  assert.equal(version.stdout.trim(), VERSION);
  for (const id of TARGETS) assert.ok(help.stdout.includes(id) && targets.stdout.includes(id), id);
});

test('convert writes the documented layout and a report', async t => {
  const dir = await workspace(t);
  const r = await cli(['convert', example('claude-code/release-kit'), '-t', 'codex,cursor', '--universal'], dir);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual((await fs.readdir(path.join(dir, 'skillbridge-out'))).sort(), ['codex', 'conversion-report.json', 'cursor', 'universal']);
  const report = JSON.parse(await fs.readFile(path.join(dir, 'skillbridge-out/conversion-report.json'), 'utf8'));
  assert.equal(report.schemaVersion, 2);
  const valid = await cli(['validate', path.join(dir, 'skillbridge-out/universal')]);
  assert.match(valid.stdout, /2 of 2/);
});

test('--dry-run and --strict write nothing; --json is parseable', async t => {
  const dir = await workspace(t);
  const dry = await cli(['convert', example('cursor/review-loop'), '--dry-run', '--json'], dir);
  assert.equal(JSON.parse(dry.stdout).skills[0].name, 'review-loop');
  const strict = await cli(['convert', example('cursor/review-loop'), '--strict'], dir);
  assert.equal(strict.code, 1);
  assert.match(strict.stderr, /nothing was written/);
  assert.deepEqual(await fs.readdir(dir), []);
  await write(dir, { 'demo/SKILL.md': skillText('Plain and portable.') });
  assert.equal((await cli(['convert', 'demo', '--strict'], dir)).code, 0);
});

test('diff shows the edits and generated files', async () => {
  const renamed = await cli(['diff', example('claude-code/release-kit'), '--target', 'antigravity']);
  assert.match(renamed.stdout, /^-3\. Use AskUserQuestion to confirm/m);
  assert.match(renamed.stdout, /^\+3\. Use ask_question to confirm/m);
  const r = await cli(['diff', example('claude-code/release-kit'), '--target', 'codex']);
  assert.match(r.stdout, /\+\+\+ codex\/ship-release\/agents\/openai\.yaml\n@@ -0,0 \+1,2 @@/);
  assert.match(r.stdout, /write-notes: SKILL\.md is unchanged/);
  assert.equal((await cli(['diff', example('cursor/review-loop')])).code, 1);
});

test('validate lists every problem and fails', async t => {
  const dir = await write(await workspace(t), { 'a/SKILL.md': '---\nname: B\ndescription: ""\nfoo: 1\n---\n' });
  const r = await cli(['validate', dir]);
  assert.equal(r.code, 1);
  assert.equal(r.stdout.match(/^ {2}- /gm).length, 4);
});

test('mistakes give a short message and a failing exit code', async () => {
  for (const [args, message] of [[['frobnicate', 'x'], /Unknown command/], [['convert'], /exactly one source/], [['convert', 'a', 'b'], /exactly one source/], [['convert', '.', '--nope'], /Unknown option/], [['convert', './missing'], /Source not found/], [['constructor', 'x'], /Unknown command/]]) {
    const r = await cli(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.stderr, message);
    assert.ok(!r.stderr.includes('    at '), 'no stack trace');
  }
});

test('terminal escape sequences from a skill are neutralised', async t => {
  const dir = await write(await workspace(t), { 'demo/SKILL.md': skillText('Use [x](\u001b[2Jgone.md) \u001b]0;title\u0007', '"\\u001b[31mfield": 1') });
  for (const args of [['inspect', dir], ['convert', dir, '--dry-run'], ['diff', dir, '--target', 'codex'], ['validate', dir]]) {
    const r = await cli(args);
    assert.ok(!/[\x00-\x08\x0b-\x1f\x7f]/.test(r.stdout + r.stderr), args[0]);
  }
});

test('unified diff output matches the format that patch reads', () => {
  const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n') + '\n';
  const after = before.replace('l3\n', 'L3\n').replace('l16\n', '').replace('l19\n', 'l19\nnew\n');
  assert.equal(unifiedDiff(before, after, 'a', 'b'), '--- a\n+++ b\n@@ -1,7 +1,7 @@\n l0\n l1\n l2\n-l3\n+L3\n l4\n l5\n l6\n@@ -14,7 +14,7 @@\n l13\n l14\n l15\n-l16\n l17\n l18\n l19\n+new\n');
  assert.equal(unifiedDiff('x', 'x', 'a', 'b'), '');
});
