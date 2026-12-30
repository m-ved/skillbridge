// The compatibility harness, checked without any agent, so that CI covers it.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { availability, claimedNames, delivery, invocationPolicy, listing } from '../scripts/compat/evaluate.js';
import { startFakeModel } from '../scripts/compat/fake-model.js';
import { promptText, toolNames } from '../scripts/compat/hosts.js';
import { isolatedEnv } from '../scripts/compat/process.js';
import { PLATFORMS } from '../src/index.js';
import { ROOT } from './helpers.js';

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
  assert.equal(listing('- deploy-now: x\nThe deploy skill is great.', 'deploy'), null);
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
  assert.equal(claimedNames(PLATFORMS.codex).get('spawn_agent'), 'usually');
});

test('agents never see the environment or the home folder of the user', () => {
  process.env.SKILLBRIDGE_TEST_TOKEN = 'secret';
  try {
    const env = isolatedEnv('/tmp/x/home');
    assert.ok(!Object.values(env).includes('secret'));
    assert.equal(env.HOME, '/tmp/x/home');
    assert.deepEqual(Object.keys(env).filter(k => /KEY|TOKEN|SECRET/.test(k)), []);
  } finally { delete process.env.SKILLBRIDGE_TEST_TOKEN; }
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
  }
  assert.equal(evidence.behaviour, 'not tested');
  assert.match(documentation, /Not tested for any platform/);
});
