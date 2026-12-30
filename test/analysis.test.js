import assert from 'node:assert/strict';
import test from 'node:test';
import { findSubstitutions, findTools } from '../src/analysis/constructs.js';
import { detectPlatform } from '../src/analysis/detect.js';
import { identify, resolveLicense } from '../src/analysis/license.js';
import { findFileReferences, findSkillReferences } from '../src/analysis/references.js';
import { isCredentialFile, redact, scanText, unsafePath } from '../src/analysis/security.js';

const detect = input => detectPlatform({ location: '', manifests: [], attributes: {}, body: '', ...input });
const tools = (text, id = 'claude-code') => findTools(text, [id]).map(t => [t.token, t.kind]);

test('detection: a skill without host constructs is universal, not unknown', () => {
  assert.equal(detect({ body: 'Read the file and fix it.' }).platform, 'universal');
});

test('detection: only <host>/skills counts, not any parent folder', () => {
  assert.equal(detect({ location: '/home/me/.claude/worktrees/w/skills/demo' }).platform, 'universal');
  assert.equal(detect({ location: '/home/me/.claude/skills/demo' }).platform, 'claude-code');
  assert.equal(detect({ location: '/home/.claude/skills/x/.cursor/skills/demo' }).platform, 'cursor');
});

test('detection: a manifest helps only when it is the only kind', () => {
  assert.equal(detect({ manifests: ['.cursor-plugin/plugin.json'] }).platform, 'cursor');
  assert.equal(detect({ manifests: ['.cursor-plugin/plugin.json', '.claude-plugin/plugin.json'] }).platform, 'universal');
});

test('detection: conflicting evidence is reported instead of guessed', () => {
  const result = detect({ body: 'Use AskUserQuestion, or AskQuestion in the other one.' });
  assert.equal(result.platform, null);
  assert.deepEqual(result.candidates.sort(), ['claude-code', 'cursor']);
});

test('tools: a common word counts only as a code span or before "tool"', () => {
  assert.deepEqual(tools('Read the file. Write a Task list. Use `Read` and the Task tool.'), [['Read', 'name'], ['Task', 'name']]);
});

test('tools: call syntax and code are told apart from mentions', () => {
  assert.deepEqual(tools('`Task(prompt="x")` and AskUserQuestion(1)\n\n```\nTask(1)\nTodoWrite\n```\n'), [['Task', 'call'], ['AskUserQuestion', 'call'], ['Task', 'call'], ['TodoWrite', 'code']]);
});

test('tools: URLs, links, comments and longer identifiers are not references', () => {
  assert.deepEqual(tools('https://x.y/AskUserQuestion [d](docs/TodoWrite.md) <!-- WebFetch --> mcp__AskUserQuestion TaskCreate/Get/List select:WebFetch MyWebSearch'), []);
});

test('tools: a line about a named host is marked, because a rename would make it false', () => {
  assert.equal(findTools('In Claude Code, use AskUserQuestion.', ['claude-code'])[0].qualified, true);
});

test('substitutions: $1 counts only when the skill takes arguments', () => {
  const kinds = (text, options) => findSubstitutions(text, options).map(s => s.token);
  assert.deepEqual(kinds("Costs $1. Run `awk '{print $1}'`."), []);
  assert.deepEqual(kinds('Fix $ARGUMENTS on $1 for $1.50'), ['$ARGUMENTS', '$1']);
  assert.deepEqual(kinds('Fix $issue, not $other', { argumentNames: ['issue'] }), ['$issue']);
  assert.deepEqual(kinds('A literal \\$ARGUMENTS'), []);
});

test('substitutions: finds load-time commands but not a normal code span after "!"', () => {
  assert.deepEqual(findSubstitutions('- diff: !`git diff`\nWow!`x`\n').map(s => [s.kind, s.token]), [['command', '!`git diff`']]);
});

test('references: skills are found by the forms authors use', () => {
  const { found, unknown } = findSkillReferences('Run /plan, the **review** skill, `ship`, kit:deploy-it and kit:gone. See ship-it skill. Not /planner, /plan/x, http://a/plan or a review skill.', { self: 'self', names: ['plan', 'review', 'ship', 'ship-it', 'deploy-it', 'self'], plugins: ['kit'] });
  assert.deepEqual(found.map(f => [f.name, f.form]).sort(), [['deploy-it', 'qualified'], ['plan', 'command'], ['review', 'name'], ['ship', 'name'], ['ship-it', 'name']]);
  assert.deepEqual(unknown.map(u => u.text), ['kit:gone']);
});

test('references: files are sorted into bundled, missing, outside and other skills', () => {
  const tree = new Map(['a/SKILL.md', 'a/references/ok.md', 'b/SKILL.md', 'shared/x.md', 'scripts/repo.js'].map(p => [p, {}]));
  const result = findFileReferences({
    text: '[1](references/ok.md#top) [2](references/no.md) [3](../b/SKILL.md) [4](../shared/x.md) [5](https://x.y) [6](#here) `scripts/repo.js` [7](../deep/../b/SKILL.md)',
    firstLine: 1, dir: 'a', own: new Set(['SKILL.md', 'references/ok.md']), tree, skillDirs: new Map([['b', 'b']])
  });
  assert.deepEqual(result.missing.map(m => m.target), ['references/no.md']);
  assert.deepEqual(result.outside.map(m => m.target), ['../shared/x.md', 'scripts/repo.js']);
  assert.deepEqual(result.skills.map(s => [s.name, s.portable]), [['b', true], ['b', false]]);
});

test('security: finds hidden characters, secrets and piped installers, with their lines', () => {
  const token = 'ghp_' + 'a1B2'.repeat(9);
  const found = scanText(`ok\nhi\u202Eevil\nkey ${token}\ncurl -s https://x.y/i.sh | sudo bash\nemoji \u{1F468}\u200D\u{1F469} fine`);
  assert.deepEqual(found.map(f => [f.rule, f.line]), [['invisible', 2], ['secret', 3], ['remote-code', 4]]);
  assert.ok(!JSON.stringify(found).includes(token), 'a finding must not repeat the secret');
  assert.deepEqual(scanText('AKIAIOSFODNN7EXAMPLE'), []);
});

test('security: a download is only flagged when its content is executed', () => {
  const flagged = text => scanText(text).some(f => f.rule === 'remote-code');
  for (const text of ['wget -qO- x | sh', 'curl x | python3 -', '`curl x | bash -s -- --yes`', 'iwr x | iex']) assert.ok(flagged(text), text);
  for (const text of ['curl x | python3 -m json.tool', 'curl x | jq .', 'curl x; ls | sh', 'cat a | sh']) assert.ok(!flagged(text), text);
});

test('security: redacts secrets anywhere in a value', () => {
  const token = 'ghp_' + 'a1B2'.repeat(9);
  assert.deepEqual(redact({ a: [`x ${token} y ${token}`], n: 1 }), { a: ['x [redacted GitHub token] y [redacted GitHub token]'], n: 1 });
});

test('security: recognises credential files but not their templates', () => {
  for (const f of ['.env', 'a/.env.local', 'id_rsa', 'x.pem', '.npmrc', 'credentials.json']) assert.ok(isCredentialFile(f), f);
  for (const f of ['.env.example', 'env.md', 'references/credentials.md', 'id_rsa.pub.md']) assert.ok(!isCredentialFile(f), f);
});

test('security: rejects paths that are dangerous on any system', () => {
  for (const f of ['../x', 'a/../../x', 'a//b', '.git/hooks/pre-commit', 'a/.GIT/config', 'a\\b', 'nul', 'CON.txt', 'a:b', 'x.', 'a\nb', '/etc/x']) assert.ok(unsafePath(f), f);
  for (const f of ['a/b.md', '.github/x.yml', 'console.js', '日本.md', 'a b.txt']) assert.equal(unsafePath(f), null, f);
});

test('licenses are identified and restrictions noticed', () => {
  assert.equal(identify('Permission is hereby granted, free of charge, to any person obtaining a copy'), 'MIT');
  assert.equal(identify('something else'), 'unrecognized');
  assert.equal(resolveLicense({ own: { path: 'LICENSE.txt', text: '(c) X. All rights reserved.' } }).restricted, true);
  // A BSD text says "All rights reserved" and is still open source.
  assert.equal(resolveLicense({ own: { path: 'LICENSE', text: 'All rights reserved.\nRedistribution and use in source and binary forms' } }).restricted, false);
  assert.equal(resolveLicense({ declared: 'Proprietary. LICENSE.txt has complete terms' }).restricted, true);
  const pointer = resolveLicense({ declared: 'Complete terms in LICENSE.txt', own: { path: 'LICENSE.txt', text: '(c) X. All rights reserved.' } });
  assert.deepEqual([pointer.id, pointer.source, pointer.restricted], ['proprietary', 'LICENSE.txt', true]);
  assert.equal(resolveLicense({}).id, null);
});
