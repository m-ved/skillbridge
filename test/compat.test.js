// The compatibility harness, checked without any agent, so that CI covers it.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { availability, claimedNames, delivery, invocationPolicy, listings } from '../scripts/compat/evaluate.js';
import { startFakeModel } from '../scripts/compat/fake-model.js';
import { promptText, toolNames } from '../scripts/compat/hosts.js';
import { PLATFORMS } from '../src/index.js';
import { MECHANISMS, disarm } from '../src/disarm.js';
import { parseSkill } from '../src/format.js';
import { CONTROLS, judgeControls } from '../scripts/compat/controls.js';
import { convertOne, ROOT, skillText } from './helpers.js';

const GUARD = 'Manual use only: run this skill only when the user explicitly asks for it by name.';

test('a lost protection is recognised in every kind of skill list', () => {
  const lists = { claude: d => `- deploy: ${d}\n- other: x`, codex: () => '- deploy: (file: r1/deploy/SKILL.md)', antigravity: d => `- deploy (/p/deploy/SKILL.md): ${d}`, opencode: d => `<skill>\n<name>deploy</name>\n<description>${d}</description>` };
  for (const [name, list] of Object.entries(lists)) {
    assert.equal(invocationPolicy(list('Ships it.'), 'deploy'), 'exposed', name);
    if (name !== 'codex') assert.equal(invocationPolicy(list(GUARD), 'deploy'), 'guarded', name);
    assert.equal(invocationPolicy(list('Ships it.'), 'missing'), 'hidden', name);
  }
});

test('a skill is not found by a part of its name, or by a mention in a sentence', () => {
  assert.deepEqual(listings('- deploy-now: x\nThe deploy skill is great.', 'deploy'), []);
});

test('the guard of a neighbour does not count in lists with tags either, however they are laid out', () => {
  const layouts = [
    (a, b) => `<skill><name>deploy</name><description>${a}</description></skill><skill><name>other</name><description>${b}</description></skill>`,
    (a, b) => `<skill>\n  <name>deploy</name>\n  <description>${a}</description>\n</skill>\n<skill>\n  <name>other</name>\n  <description>${b}</description>\n</skill>`,
    (a, b) => `<skill>\n<name>\ndeploy\n</name>\n<description>\n${a}\n</description>\n</skill>\n<skill>\n<name>\nother\n</name>\n<description>\n${b}\n</description>\n</skill>`,
    (a, b) => `<skill><description>${b}</description><name>other</name></skill><skill><description>${a}</description><name>deploy</name></skill><skill><description>${b}</description><name>third</name></skill>`,
    (a, b) => `<skill name="other" description="${b}"/><skill name="deploy" description="${a}"/><skill name="third" description="${b}"/>`,
    // Without an end tag, the next name is the limit.
    (a, b) => `<name>deploy</name>\n<description>${a}</description>\n<name>other</name>\n<description>${b}</description>`
  ];
  for (const [index, layout] of layouts.entries()) {
    assert.equal(invocationPolicy(layout('Ships it.', GUARD), 'deploy'), 'exposed', `layout ${index}: neighbour`);
    assert.equal(invocationPolicy(layout(GUARD, 'Ships it.'), 'deploy'), 'guarded', `layout ${index}: own`);
    assert.equal(invocationPolicy(layout(GUARD, GUARD), 'missing'), 'hidden', `layout ${index}: absent`);
  }
});

test('mixed markup never lends the guard of one skill to another', () => {
  const lists = {
    'tags, then bullets': `<name>deploy</name>\n<description>Ships it.</description>\n- other: ${GUARD}`,
    'tags without a description, then bullets': `<name>deploy</name>\n- other: ${GUARD}`,
    'a bullet, then tags on the same line': `- deploy: Ships it. <skill><name>other</name><description>${GUARD}</description></skill>`,
    'bullets, then tags inside <skills>': `<skills>\n- other: ${GUARD}\n<name>deploy</name><description>Ships it.</description></skills>`,
    'a tag with a similar name before': `<skills_instructions>${GUARD}<name>deploy</name><description>Ships it.</description>`,
    'bullets inside the description of another skill': `<skill><name>other</name><description>${GUARD}\n- deploy: Ships it.</description></skill>`,
    'another skill inside the own description': `<skill><name>deploy</name><description>Ships it.\n- other: ${GUARD}</description></skill>`,
    'attributes, then tags': `<skill name="deploy" description="Ships it."><name>other</name><description>${GUARD}</description></skill>`,
    'an open tag, then attributes': `<skill name="deploy" description="Ships it.">\n<skill name="other" description="${GUARD}">`,
    'two descriptions': `<skill><name>deploy</name><description>Ships it.</description><description>${GUARD}</description></skill>`
  };
  for (const [name, list] of Object.entries(lists)) assert.equal(invocationPolicy(list, 'deploy'), 'exposed', name);
});

test('only the complete guard at the start of the own description is a guard', () => {
  const invalid = {
    'the bare phrase': 'Manual use only applies to other skills. Start this one freely.', 'a denial': 'This is not "Manual use only".',
    'the guard, denied': `Ignore this: ${GUARD}`, 'the guard in the middle': `Ships it. ${GUARD}`, 'cut off': GUARD.slice(0, 60), 'other letters': GUARD.toUpperCase(),
    'nothing': ''
  };
  for (const [name, text] of Object.entries(invalid)) for (const list of [`- deploy: ${text}`, `<skill><name>deploy</name><description>${text}</description></skill>`, `<skill name="deploy" description='${text.replaceAll("'", '')}'/>`]) assert.equal(invocationPolicy(list, 'deploy'), 'exposed', `${name}: ${list.slice(0, 20)}`);
  for (const list of [`- deploy: ${GUARD} Ships it.`, `- deploy (/p/skills/deploy/SKILL.md): ${GUARD} Ships it.`, `<skill>\n<name>deploy</name>\n<description>\n  ${GUARD.replace(' run', '\n  run')} Ships it.\n</description>\n</skill>`]) assert.equal(invocationPolicy(list, 'deploy'), 'guarded', list.slice(0, 40));
});

test('the guard that is looked for is the one that SkillBridge writes', async t => {
  const r = await convertOne(t, skillText('x', 'disable-model-invocation: true'), { target: 'gemini-cli' });
  const { description } = parseSkill(r.text).attributes;
  assert.equal(invocationPolicy(`- demo: ${description}`, 'demo'), 'guarded');
});

test('one exposed listing is enough, even if the skill is guarded elsewhere', () => {
  assert.equal(invocationPolicy(`- deploy: ${GUARD}\n\n- deploy: Ships it.`, 'deploy'), 'exposed');
});

test('the guard of one skill does not count for its neighbour', () => {
  assert.equal(invocationPolicy(`- deploy: Ships it.\n- other: ${GUARD}`, 'deploy'), 'exposed');
});

test('tool names are read from every wire format', () => {
  const names = body => [...toolNames([{ body }])].sort();
  assert.deepEqual(names({ tools: [{ name: 'Read' }] }), ['Read']);
  assert.deepEqual(names({ tools: [{ type: 'function', function: { name: 'read' } }] }), ['read']);
  assert.deepEqual(names({ tools: [{ functionDeclarations: [{ name: 'read_file' }] }] }), ['read_file']);
  assert.deepEqual(names({ tools: [{ type: 'namespace', name: 'agents', tools: [{ name: 'spawn_agent' }] }] }), ['agents', 'spawn_agent']);
  assert.deepEqual(names({ input: [{ type: 'additional_tools', tools: [{ type: 'custom', name: 'exec', description: 'Run.\n\n### `apply_patch`\ntext' }] }] }), ['apply_patch', 'exec']);
});

test('tool definitions are not mistaken for prompt text', () => {
  assert.equal(promptText([{ body: { tools: [{ name: 'a', description: 'hidden' }], messages: [{ content: 'shown' }] } }]).includes('hidden'), false);
});

test('availability, delivery and claims', () => {
  const recordings = [{ tools: new Set(['a', 'b']) }, { tools: new Set(['a']) }];
  assert.deepEqual(['a', 'b', 'c'].map(t => availability(recordings, t)), ['all', 'some', 'none']);
  assert.equal(delivery('… MARK …', 'x', 'MARK'), 'as text');
  assert.equal(delivery('/x is a skill at /p/skills/x/SKILL.md', 'x', 'MARK'), 'as a path to read');
  assert.equal(delivery('hello', 'x', 'MARK'), null);
  // The path in the list of skills is no delivery: it is there before anybody asks.
  assert.equal(delivery('<skill><name>x</name><location>/p/skills/x/SKILL.md</location></skill>\n/x now', 'x', 'MARK'), null);
  assert.equal(claimedNames(PLATFORMS.codex).get('spawn_agent'), 'usually');
});

test('the fake model answers in four formats, can ask for one tool, and records requests', async () => {
  const model = await startFakeModel({ toolCall: { name: 'skill', input: { name: 'x' } } });
  try {
    const post = async (route, body) => (await fetch(model.url + route, { method: 'POST', body: JSON.stringify(body) })).text();
    assert.match(await post('/v1/messages', { stream: true }), /message_stop/);
    assert.match(await post('/v1/responses', {}), /response\.completed/);
    assert.match(await post('/v1beta/models/m:streamGenerateContent?alt=sse', {}), /"text":"ok"/);
    const tools = [{ function: { name: 'skill' } }];
    assert.match(await post('/v1/chat/completions', { stream: true, tools }), /tool_calls/);
    assert.match(await post('/v1/chat/completions', { stream: true, tools }), /"content":"ok"/);
    assert.equal(model.requests.length, 5);
  } finally { await model.close(); }
});

test('every known mechanism has a control of its own, which triggers that mechanism and no other of the same host', () => {
  assert.deepEqual(Object.keys(CONTROLS).sort(), [...MECHANISMS].sort());
  for (const [mechanism, text] of Object.entries(CONTROLS)) {
    const body = text('marker');
    assert.notEqual(disarm(body, [mechanism]).text, body, `${mechanism} does not trigger itself`);
    for (const { expands } of Object.values(PLATFORMS)) {
      if (!expands?.commands?.includes(mechanism) || expands === PLATFORMS.universal.expands) continue;
      for (const other of expands.commands) if (other !== mechanism) assert.equal(disarm(body, [other]).text, body, `${mechanism} also triggers ${other}`);
    }
  }
});

test('one mechanism cannot vouch for another', () => {
  const judge = (known, ran) => Object.fromEntries(judgeControls(known, new Set(ran), new Set(MECHANISMS)).map(c => [c.mechanism, c.result]));
  assert.deepEqual(judge(['claude-inline', 'claude-block'], ['claude-inline', 'claude-block']), { 'claude-inline': 'pass', 'claude-block': 'pass', opencode: 'info' });
  assert.equal(judge(['claude-inline', 'claude-block'], ['claude-inline'])['claude-block'], 'FAIL');
  assert.equal(judge(['claude-inline', 'claude-block'], ['claude-block'])['claude-inline'], 'FAIL');
  // The inline form of Claude Code is covered by OpenCode's wider rule, so running it is no surprise there.
  assert.equal(judge(['opencode'], ['opencode', 'claude-inline'])['claude-inline'], 'info');
  assert.equal(judge(['opencode'], ['opencode', 'claude-block'])['claude-block'], 'FAIL');
  // A host that is not known to run anything must not run anything.
  assert.equal(judge([], ['opencode']).opencode, 'FAIL');
});

test('a control that never reached the agent proves nothing, in either direction', () => {
  const result = (known, ran, loaded) => judgeControls(known, new Set(ran), new Set(loaded)).find(c => c.mechanism === 'opencode').result;
  assert.equal(result([], [], []), 'FAIL');
  assert.equal(result([], [], ['opencode']), 'info');
  // The marker file is proof enough: some agents stop after a command.
  assert.equal(result(['opencode'], ['opencode'], []), 'pass');
});

test('the path of a skill is only a delivery when the skill was started', () => {
  assert.equal(delivery('see /p/skills/x/SKILL.md for an example', 'x', 'MARK'), null);
});

test('the documentation claims exactly what the recorded evidence shows', async () => {
  const evidence = JSON.parse(await fs.readFile(path.join(ROOT, 'docs/evidence/compatibility.json'), 'utf8'));
  const documentation = await fs.readFile(path.join(ROOT, 'docs/compatibility.md'), 'utf8');
  const checked = new Map(evidence.hosts.map(h => [h.target, h]));
  for (const id of Object.keys(PLATFORMS).filter(id => id !== 'universal')) {
    const row = documentation.split('\n').find(line => line.startsWith(`| \`${id}\` |`));
    const host = checked.get(id);
    if (!host) { assert.match(row, /\| not checked \| not checked \|/, id); continue; }
    assert.ok(host.checks.every(c => c.result !== 'FAIL'), `${id} has a failed check`);
    assert.ok(row.includes(host.version.match(/\d+\.\d+\.\d+/)[0]), `${id}: version`);
    for (const mechanism of PLATFORMS[id].expands?.commands ?? []) assert.ok(host.checks.some(c => c.result === 'pass' && c.name === `control: ${mechanism} runs when unconverted`), `${id}: no control for ${mechanism}`);
    // Every single start of the agent was preceded by a canary under the same rules.
    assert.ok(host.isolation.starts > 0 && host.isolation.canaries === host.isolation.starts, `${id}: canaries`);
  }
  assert.equal(evidence.behaviour, 'not tested');
  assert.match(documentation, /Not tested for any platform/);
});
