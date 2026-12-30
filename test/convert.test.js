import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { checkMetadata, parseSkill } from '../src/format.js';
import { convert, inspect, PLATFORMS, TARGETS, writeExport } from '../src/index.js';
import { convertOne, example, skillText, workspace, write } from './helpers.js';

const others = TARGETS.filter(t => t !== 'claude-code');

test('a target equal to the source gets every file unchanged', async t => {
  const text = skillText('Use `AskUserQuestion` with $ARGUMENTS.\n!`date`', 'context: fork   # keep me\nhooks: {}\ndisable-model-invocation: true');
  const r = await convertOne(t, text, { target: 'claude-code' });
  assert.equal(r.text, text);
  assert.deepEqual(r.output.changes, []);
});

test('a portable skill is passed through byte for byte to every target', async t => {
  const text = '---\n# a comment\nname:   demo\ndescription: "Plain."\n---\r\nRead the file.\r\n';
  for (const target of TARGETS) {
    const r = await convertOne(t, text, { source: 'auto', target });
    assert.equal(r.text, text, target);
    assert.equal(r.skill.outputs[0].status, 'ready', target);
  }
});

test('manual-only skills stay manual-only on every target', async t => {
  for (const spelling of ['true', 'yes', 'on', '1']) {
    for (const target of others) {
      const r = await convertOne(t, skillText('Deploy.', 'disable-model-invocation: ' + spelling), { target });
      const { attributes } = parseSkill(r.text);
      const native = attributes['disable-model-invocation'] === true;
      const sidecar = r.file('agents/openai.yaml') && parse(r.file('agents/openai.yaml')).policy.allow_implicit_invocation === false;
      const guard = attributes.description.startsWith('Manual use only') && /only if the user explicitly asked/.test(r.text);
      assert.ok(native || sidecar || guard, `${target} lost the setting`);
      // A target without a complete native setting has to say so.
      assert.equal(guard, r.warnings.includes('field:disable-model-invocation'), target);
    }
  }
});

test('Codex: the invocation policy is merged into existing settings', async t => {
  const r = await convertOne(t, { 'SKILL.md': skillText('x', 'disable-model-invocation: true'), 'agents/openai.yaml': 'interface:\n  display_name: Demo\npolicy:\n  products: [codex]\n' });
  assert.deepEqual(parse(r.file('agents/openai.yaml')), { interface: { display_name: 'Demo' }, policy: { products: ['codex'], allow_implicit_invocation: false } });
});

test('Codex: unreadable settings are kept and the written guard is used instead', async t => {
  const r = await convertOne(t, { 'SKILL.md': skillText('x', 'disable-model-invocation: true'), 'agents/openai.yaml': 'policy: [broken' });
  assert.equal(r.file('agents/openai.yaml'), 'policy: [broken');
  assert.match(parseSkill(r.text).attributes.description, /^Manual use only/);
  assert.ok(r.warnings.includes('sidecar-unreadable'));
});

test('permission grants never cross hosts; restrictions become instructions', async t => {
  for (const target of others) {
    const r = await convertOne(t, skillText('x', 'allowed-tools: Bash(*)\ndisallowed-tools: WebFetch'), { target });
    assert.ok(!('allowed-tools' in parseSkill(r.text).attributes), target);
    assert.match(r.text, /Do not use these tools.*`WebFetch`/);
    assert.ok(r.warnings.includes('field:disallowed-tools'));
  }
});

test('hooks and forked context are reported, never silently dropped', async t => {
  const r = await convertOne(t, skillText('x', 'context: fork\nagent: Explore\nhooks:\n  PreToolUse: []'));
  assert.ok(r.warnings.includes('field:hooks') && r.warnings.includes('field:context'));
  assert.match(r.findings.find(d => d.code === 'field:hooks').message, /PreToolUse/);
  assert.match(r.text, /separate subagent of type `Explore`/);
});

test('settings the target supports are kept natively', async t => {
  const fields = 'argument-hint: [issue-number]\nuser-invocable: false\npaths: "**/*.ts, src/**"';
  const attributes = async target => parseSkill((await convertOne(t, skillText('x', fields), { target })).text).attributes;
  assert.deepEqual((await attributes('cursor')).paths, ['**/*.ts', 'src/**']);
  assert.equal((await attributes('github-copilot'))['argument-hint'], '[issue-number]');
  assert.equal((await attributes('github-copilot'))['user-invocable'], false);
  assert.equal((await attributes('antigravity'))['disable-slash-command'], true);
});

test('when_to_use is merged into the description, which is what other agents read', async t => {
  const r = await convertOne(t, skillText('x', 'when_to_use: Use after a failed build.'));
  assert.equal(parseSkill(r.text).attributes.description, 'A test skill. Use after a failed build.');
});

test('unknown fields move to metadata with their original spelling', async t => {
  const r = await convertOne(t, skillText('x', 'version: 1.10\ntags: [a, b]\nnested: { deep: { x: 1 } }\nmetadata:\n  build: 007\n  version: "2"'));
  assert.deepEqual(parseSkill(r.text).attributes.metadata, { build: '007', version: '2', tags: 'a, b' });
  assert.ok(r.codes.includes('metadata-converted') && r.codes.includes('fields-moved'));
  assert.match(r.findings.find(d => d.code === 'fields-dropped').message, /version, nested/);
});

test('tools are renamed only where the target documents a name', async t => {
  const body = 'Ask with AskUserQuestion, then use the `Task` tool and `TodoWrite`.';
  const known = await convertOne(t, skillText(body), { target: 'antigravity' });
  assert.match(known.text, /Ask with ask_question, then use the `invoke_subagent` tool and `update_steps`\./);
  assert.ok(!known.text.includes('skillbridge:begin'), 'a complete rename needs no notes');
  const universal = await convertOne(t, skillText(body), { target: 'universal' });
  assert.ok(universal.text.includes(body), 'prose is not touched without a name');
  assert.match(universal.text, /`AskUserQuestion`: Claude Code's user-question tool\. Use the equivalent here; if there is none, ask the user/);
});

test('a tool name that is also a common word is set in code', async t => {
  assert.match((await convertOne(t, skillText('Use WebFetch first.'), { target: 'opencode' })).text, /Use `webfetch` first\./);
});

test('code, URLs and links survive exactly, and calls are explained', async t => {
  const body = 'See https://x.dev/AskUserQuestion and [d](docs/TodoWrite.md).\n\n1. step\n\n       ```js\n       AskUserQuestion({ questions: [] })\n       ```\n\nRun `Task(prompt="x")`.';
  const r = await convertOne(t, { 'SKILL.md': skillText(body), 'docs/TodoWrite.md': 'x' }, { target: 'antigravity' });
  assert.ok(r.text.includes(body));
  assert.ok(r.warnings.includes('tool-call'));
  assert.match(r.text, /Use `ask_question` here\. Follow its own argument schema/);
});

test('works in languages other than English', async t => {
  const r = await convertOne(t, skillText('**`AskUserQuestion`** で確認し、`WebSearch` は対象外です。'), { target: 'antigravity' });
  assert.match(r.text, /\*\*`ask_question`\*\* で確認し、`search_web` は対象外です。/);
});

test('host tools in bundled documents are explained, and the documents are not modified', async t => {
  const reference = 'Call AskUserQuestion first.';
  const r = await convertOne(t, { 'SKILL.md': skillText('Read references/a.md.'), 'references/a.md': reference }, { target: 'antigravity' });
  assert.equal(r.file('references/a.md'), reference);
  assert.match(r.text, /`AskUserQuestion`: Claude Code's user-question tool\. Use `ask_question` here/);
});

test('placeholders and load-time commands are explained', async t => {
  const r = await convertOne(t, skillText('Fix $issue. Run ${CLAUDE_SKILL_DIR}/x and ${CLAUDE_PLUGIN_ROOT}/y.\n\n!`git diff`', 'arguments: [issue, branch]'));
  for (const text of [/`\$issue`: replace with the text the user gave.*issue, branch/, /`\$\{CLAUDE_SKILL_DIR\}`: replace with the absolute path/, /`\$\{CLAUDE_PLUGIN_ROOT\}`: this folder belongs to the original plugin/, /It has not been run/]) assert.match(r.text, text);
  assert.ok(r.warnings.includes('plugin-files') && r.warnings.includes('dynamic-command'));
});

test('a description beyond the limit is shortened and kept in full in the notes', async t => {
  const long = 'word '.repeat(300) + 'end-of-description';
  const r = await convertOne(t, `---\nname: demo\ndescription: ${long}\n---\nx\n`);
  assert.ok(parseSkill(r.text).attributes.description.length <= 1024);
  assert.match(r.text, /Full description: .*end-of-description/);
  assert.ok(r.warnings.includes('description-shortened'));
});

test('invalid names are repaired and missing descriptions derived, with a warning', async t => {
  const r = await convertOne(t, '---\nname: My Skill!\n---\n# Fix things\n');
  assert.deepEqual([r.output.name, parseSkill(r.text).attributes.description], ['my-skill', 'Fix things']);
  assert.ok(r.warnings.includes('name-normalized') && r.warnings.includes('description-derived'));
});

test('credential files and installed packages are left out, visibly', async t => {
  const r = await convertOne(t, { 'SKILL.md': skillText('x'), '.env': 'KEY=1', '.env.example': 'KEY=', 'node_modules/a/index.js': '1' });
  assert.deepEqual(r.paths, ['.env.example', 'SKILL.md']);
  assert.ok(r.warnings.includes('credential-file') && r.warnings.includes('skipped-folder'));
  assert.ok(!JSON.stringify(r.report).includes('KEY=1'));
});

test('converting an export again changes nothing', async t => {
  const dir = await workspace(t);
  for (const target of TARGETS) {
    const first = await convert(example('claude-code/release-kit'), { targets: [target] });
    await writeExport(first, path.join(dir, target));
    for (const o of first.outputs) {
      // Told the truth about its origin, the compiler replaces its own notes instead of stacking them.
      const again = await convert(path.join(dir, target, target, o.name), { source: 'claude-code', targets: [target] });
      const text = again.outputs[0].files.find(f => f.path === 'SKILL.md').data.toString('utf8');
      assert.ok(text.split('skillbridge:begin').length <= 2, target);
    }
    for (const o of first.outputs) {
      const same = await convert(path.join(dir, target, target, o.name), { source: target, targets: [target] });
      assert.equal(same.outputs[0].files.find(f => f.path === 'SKILL.md').sha256, o.files.find(f => f.path === 'SKILL.md').sha256, target);
    }
  }
});

test('every output of the examples is valid for its target', async () => {
  for (const name of ['claude-code/release-kit', 'claude-code/review-gate', 'cursor/review-loop']) {
    const { outputs } = await convert(example(name), { targets: TARGETS });
    for (const { target, name: skill, files } of outputs) {
      const extra = [...Object.values(PLATFORMS[target].fields), PLATFORMS[target].hideFromUserField, 'version'];
      assert.deepEqual(checkMetadata(parseSkill(files.find(f => f.path === 'SKILL.md').data.toString()).attributes, { folderName: skill, extraFields: extra }), [], `${target}/${skill}`);
    }
  }
});

test('collections: skills, plugin prefix, dependencies and license', async t => {
  const dir = await write(await workspace(t), {
    LICENSE: 'Permission is hereby granted, free of charge, to any person obtaining a copy',
    '.claude-plugin/plugin.json': '{"name":"kit"}',
    'skills/a/SKILL.md': skillText('Run kit:b, then /c.', '', 'a'),
    'skills/b/SKILL.md': skillText('x', '', 'b'),
    'skills/b/examples/nested/SKILL.md': skillText('a resource, not a skill', '', 'nested'),
    'skills/c/SKILL.md': '---\nname: [broken\n---\n'
  });
  const { report, outputs } = await convert(dir, { targets: ['codex'] });
  assert.deepEqual(report.skills.map(s => s.name), ['a', 'b']);
  assert.deepEqual(report.failures.map(f => f.path), ['skills/c/SKILL.md']);
  assert.deepEqual(report.skills[0].dependsOn, ['b']);
  assert.match(outputs[0].files.find(f => f.path === 'SKILL.md').data.toString(), /`kit:b`: skills from the same collection/);
  assert.ok(outputs[0].files.some(f => f.path === 'LICENSE'));
  assert.equal(report.skills[0].license.id, 'MIT');

  const only = await convert(dir, { targets: ['codex'], skills: ['a'] });
  assert.ok(only.report.skills[0].outputs[0].diagnostics.some(d => d.code === 'dependency-not-included'));
  await assert.rejects(convert(dir, { skills: ['zzz'] }), /No convertible skill named zzz/);
});

test('collections: a skill at the root does not swallow the others', async t => {
  const dir = await write(await workspace(t), { 'SKILL.md': skillText('root', '', 'root'), 'notes.md': 'mine', 'skills/a/SKILL.md': skillText('a', '', 'a'), 'skills/a/x.md': 'not mine' });
  const { report } = await convert(dir);
  assert.deepEqual(report.skills.map(s => [s.name, s.sourceFiles.map(f => f.path)]), [['root', ['SKILL.md', 'notes.md']], ['a', ['SKILL.md', 'x.md']]]);
});

test('duplicate names stop a conversion but not an inspection', async t => {
  const dir = await write(await workspace(t), { 'x/a/SKILL.md': skillText('1', '', 'a'), 'y/a/SKILL.md': skillText('2', '', 'a') });
  await assert.rejects(convert(dir), /occur more than once.*\n.*x\/a, y\/a/);
  assert.equal((await inspect(dir)).skills.length, 2);
});

test('the same input always gives the same report and files', async t => {
  const dir = await workspace(t);
  const run = async name => {
    const result = await convert(example('claude-code/release-kit'), { targets: TARGETS });
    const out = await writeExport(result, path.join(dir, name));
    return fs.readFile(path.join(out, 'conversion-report.json'), 'utf8');
  };
  const [a, b] = [await run('a'), await run('b')];
  assert.equal(a, b);
  assert.ok(!a.includes(dir) && !a.includes(example('')), 'reports must not contain local paths');
});

test('unknown targets and sources are refused', async () => {
  await assert.rejects(convert(example('cursor/review-loop'), { targets: ['nope'] }), /Unknown target: nope/);
  await assert.rejects(convert(example('cursor/review-loop'), { source: '__proto__' }), /Unknown source platform/);
});
