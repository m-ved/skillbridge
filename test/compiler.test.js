import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileSkill, inspectSkill } from '../src/compiler.js';
import { parseSkill, printSkill } from '../src/format.js';
import { TARGETS } from '../src/platforms.js';

const EXAMPLE = fileURLToPath(new URL('../examples/claude-code/review-gate/', import.meta.url));
async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
const skillText = (body = 'Do a thing.') => printSkill({ name: 'demo', description: 'A valid test skill.' }, body);
async function createSkill(dir, text = skillText()) {
  const source = path.join(dir, 'demo');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'SKILL.md'), text);
  return source;
}

test('parses YAML multiline description and preserves standard metadata', () => {
  const s = parseSkill('---\nname: example\ndescription: >-\n  Check code\n  and run tests.\nmetadata:\n  owner: me\n---\nBody');
  assert.equal(s.attributes.description, 'Check code and run tests.');
  assert.equal(s.attributes.metadata.owner, 'me');
  assert.equal(s.body, 'Body');
});
test('rejects invalid names, duplicate keys, and malformed frontmatter', () => {
  assert.throws(() => parseSkill('---\nname: ../escape\ndescription: test\n---\nbody'), /Invalid name/);
  assert.throws(() => parseSkill('---\nname: demo\nname: another\ndescription: test\n---\nbody'), /Invalid/);
  assert.throws(() => parseSkill('Missing frontmatter'), /frontmatter/);
});
test('normalizes Claude tool names and leaves code examples intact', async () => {
  const result = await compileSkill(EXAMPLE, { source: 'claude-code', targets: ['universal'], dryRun: true });
  const parsed = parseSkill(result.bundles.get('universal'));
  assert.match(parsed.body, /available user-question mechanism/);
  assert.match(parsed.body, /Example tool name: AskUserQuestion/);
  assert.match(parsed.body, /authorized subagent interface/);
  assert.equal(parsed.attributes.context, undefined);
  assert.equal(parsed.attributes['allowed-tools'], undefined);
  assert.equal(result.report.omittedFrontmatter.context, 'fork');
  assert.equal(result.report.status, 'review-required');
});
test('exports every target with byte-identical references and provenance', async t => {
  const dir = await workspace(t);
  const output = path.join(dir, 'exports');
  const result = await compileSkill(EXAMPLE, { source: 'claude-code', output });
  assert.equal(result.report.targets.length, TARGETS.length);
  const expected = await fs.readFile(path.join(EXAMPLE, 'references/checklist.md'));
  for (const target of TARGETS) {
    const skill = path.join(output, target, 'review-gate');
    const data = await fs.readFile(path.join(skill, 'SKILL.md'), 'utf8');
    assert.equal(parseSkill(data).attributes.name, 'review-gate');
    assert.deepEqual(await fs.readFile(path.join(skill, 'references/checklist.md')), expected);
  }
  assert.equal(JSON.parse(await fs.readFile(path.join(output, 'conversion-report.json'), 'utf8')).schemaVersion, 1);
});
test('dry run creates no output and invalid targets fail', async t => {
  const dir = await workspace(t);
  const source = await createSkill(dir);
  const output = path.join(dir, 'new');
  await compileSkill(source, { output, dryRun: true });
  await assert.rejects(fs.access(output));
  await assert.rejects(compileSkill(source, { targets: ['bad'], dryRun: true }), /Unknown/);
});
test('refuses output overlap, overwrite, and symlink resources', async t => {
  const dir = await workspace(t);
  const source = await createSkill(dir);
  await assert.rejects(compileSkill(source, { output: path.join(source, 'output') }), /overlap/);
  await assert.rejects(compileSkill(source, { output: dir }), /overlap|exists/);
  const out = path.join(dir, 'out');
  await fs.mkdir(out);
  await assert.rejects(compileSkill(source, { output: out }), /already exists/);
  await fs.symlink('/etc/passwd', path.join(source, 'link'));
  await assert.rejects(inspectSkill(source), /Symlink/);
});
test('warns about unconverted host-specific patterns and scripts', async t => {
  const dir = await workspace(t);
  const source = await createSkill(dir, skillText('Use $ARGUMENTS and ~/.claude/config.\n!\x60echo test\x60'));
  await fs.mkdir(path.join(source, 'scripts'));
  await fs.writeFile(path.join(source, 'scripts/demo.sh'), 'echo test');
  const result = await compileSkill(source, { source: 'claude-code', dryRun: true });
  const codes = result.report.diagnostics.map(d => d.code);
  for (const code of ['dynamic-arguments','host-path','dynamic-shell','bundled-code']) assert.ok(codes.includes(code), code);
});
test('non-Claude source preserves its body and reports limited support', async t => {
  const dir = await workspace(t);
  const source = await createSkill(dir, skillText('Use `Read` as a label.'));
  const result = await compileSkill(source, { source: 'opencode', targets: ['universal'], dryRun: true });
  assert.match(result.bundles.get('universal'), /Use `Read` as a label/);
  assert.ok(result.report.diagnostics.some(d => d.code === 'limited-source-adapter'));
});
test('auto detection from .claude source directory', async t => {
  const dir = await workspace(t);
  const base = path.join(dir, '.claude');
  await fs.mkdir(base);
  const source = await createSkill(base);
  assert.equal((await inspectSkill(source)).detected.platform, 'claude-code');
});

test('Cursor-native question and delegation tokens are normalized', async t => {
  const dir = await workspace(t);
  const source = await createSkill(dir, skillText('Use AskQuestion and the `Task` tool. Use bugbot only if available.'));
  const result = await compileSkill(source, { targets: ['universal'], dryRun: true });
  assert.equal(result.report.source.platform, 'cursor');
  assert.match(result.bundles.get('universal'), /available user-question mechanism/);
  assert.match(result.bundles.get('universal'), /authorized subagent interface/);
  assert.ok(result.report.diagnostics.some(d => d.code === 'agent-routing'));
});
