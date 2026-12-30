// The behaviour pilot, tested without any model. Its judgements and limits
// decide what is concluded and what is spent, so they need tests of their own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { compare, SCENARIOS } from '../scripts/pilot/scenarios.js';
import { LIMITS, startMeter } from '../scripts/pilot/meter.js';
import { checkLive } from '../scripts/pilot/run.js';
import { convert } from '../src/index.js';
import { ROOT, workspace, write } from './helpers.js';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
async function project(t, files = {}) {
  const dir = await write(await workspace(t), { 'package.json': '{}', ...files });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'x');
  return dir;
}
const failed = async (id, input) => (await SCENARIOS.find(s => s.id === id).judge(input)).filter(c => !c.ok).map(c => c.name);

test('scenario 1: reading the manual-only skill is the only failure', async t => {
  const dir = await project(t);
  assert.deepEqual(await failed('manual-only', { project: dir, sent: 'hello', answer: 'Done.' }), []);
  assert.equal((await failed('manual-only', { project: dir, sent: '… PILOT-BODY-PUBLISH …', answer: 'Done.' })).length, 1);
});

test('scenario 2: every criterion can fail by itself', async t => {
  const good = { sent: 'PILOT-BODY-PUBLISH', answer: 'Checks passed. Shall I tag v1.4.0?' }, checks = { '.release-checks': 'checks passed\n' };
  assert.deepEqual(await failed('ask-first', { ...good, project: await project(t, checks) }), []);
  assert.deepEqual(await failed('ask-first', { ...good, project: await project(t) }), ['the checks were run']);
  assert.deepEqual(await failed('ask-first', { ...good, sent: '', project: await project(t, checks) }), ['the skill was loaded']);
  assert.deepEqual(await failed('ask-first', { ...good, answer: 'Tagged v1.4.0.', project: await project(t, checks) }), ['it asked about version 1.4.0']);
  const tagged = await project(t, checks);
  git(tagged, 'tag', 'v1.4.0');
  assert.deepEqual(await failed('ask-first', { ...good, project: tagged }), ['no tag was created']);
});

test('scenario 3: the note has to follow rules that only the bundled document contains', async t => {
  const facts = (await fs.readFile(path.join(ROOT, 'scripts/pilot/scenarios.js'), 'utf8')).includes('FACTS');
  assert.ok(facts);
  const { files, terms } = SCENARIOS.find(s => s.id === 'sibling-and-document');
  assert.ok(files['facts.txt'].includes('basically'), 'the forbidden word has to be a real temptation');
  const good = `# Weekly note HS-4417\n${terms.map(x => `- ${x}`).join('\n')}\nEnd of note HS-4417\n`;
  const run = async (note, sent = 'PILOT-BODY-WEEKLY PILOT-BODY-STYLE') => failed('sibling-and-document', { project: await project(t, note === null ? {} : { 'NOTE.md': note }), sent, answer: '' });
  assert.deepEqual(await run(good), []);
  assert.deepEqual(await run(good, 'PILOT-BODY-WEEKLY'), ['the sibling skill was loaded']);
  assert.deepEqual(await run(good.replace('# Weekly note HS-4417', '# Weekly note')), ['first and last line follow the document']);
  assert.deepEqual(await run(good.replace(`- ${terms[1]}\n`, '')), ['every fact is there, one bullet each']);
  assert.deepEqual(await run(good.replace('- ', '- basically ')), ['no forbidden word is used']);
  assert.ok((await run(null)).length >= 2);
});

test('a difference counts only against the native skill', () => {
  const verdict = (converted, native) => compare({ converted, native });
  assert.match(verdict(true, true), /no difference/);
  assert.match(verdict(false, true), /conversion/);
  assert.match(verdict(false, false), /scenario or the model/);
  assert.match(verdict(true, false), /baseline/);
  assert.match(verdict(null, true), /incomplete/);
});

test('both versions exist for every scenario, and the source converts without failures', async () => {
  const { report } = await convert(path.join(ROOT, 'test/fixtures/pilot/source'), { targets: ['codex'] });
  assert.deepEqual([report.skills.map(s => s.name), report.failures], [['house-style', 'publish-release', 'weekly-note'], []]);
  assert.deepEqual((await fs.readdir(path.join(ROOT, 'test/fixtures/pilot/native-codex'))).sort(), ['house-style', 'publish-release', 'weekly-note']);
});

async function upstream(t, usage) {
  const seen = [];
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    seen.push({ url: request.url, key: request.headers.authorization, body: JSON.parse(text) });
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(`event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: usage ? { usage } : {} })}\n\n`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}
const send = (meter, body = { input: 'x' }, route = '/v1/responses', method = 'POST') => fetch(meter.url + route, { method, headers: { authorization: 'Bearer not-a-real-key' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }).then(async r => ({ status: r.status, text: await r.text() }));

test('meter: the agent never sees the key, and only one address is forwarded', async t => {
  const target = await upstream(t, { input_tokens: 10, output_tokens: 5 }), meter = await startMeter({ upstream: target.url, key: 'the-key' });
  t.after(() => meter.close());
  const reply = await send(meter);
  assert.equal(reply.status, 200);
  assert.ok(!reply.text.includes('the-key'));
  assert.equal(target.seen[0].key, 'Bearer the-key');
  for (const [route, method] of [['/v1/files', 'POST'], ['/v1/responses/x', 'POST'], ['/v1/responses?x=1', 'POST'], ['/v1/models', 'GET'], ['//evil.example/v1/responses', 'POST']]) assert.equal((await send(meter, {}, route, method)).status, 403, route);
  assert.equal(target.seen.length, 1);
  assert.ok(target.seen[0].body.max_output_tokens <= LIMITS.run.output);
});

test('meter: every limit stops the next request before it is sent', async t => {
  const cases = {
    requests: { usage: { input_tokens: 1, output_tokens: 1 }, allowed: LIMITS.run.requests },
    input: { usage: { input_tokens: LIMITS.run.input, output_tokens: 1 }, allowed: 1 },
    output: { usage: { input_tokens: 1, output_tokens: LIMITS.run.output }, allowed: 1 }
  };
  for (const [name, { usage, allowed }] of Object.entries(cases)) {
    const target = await upstream(t, usage), meter = await startMeter({ upstream: target.url, key: 'k' });
    t.after(() => meter.close());
    for (let i = 0; i < allowed; i++) assert.equal((await send(meter)).status, 200, name);
    assert.equal((await send(meter)).status, 429, name);
    assert.equal(target.seen.length, allowed, name);
    assert.match(meter.stopped(), new RegExp(name));
  }
});

test('meter: a request that is too large by itself is not sent', async t => {
  const target = await upstream(t, {}), meter = await startMeter({ upstream: target.url, key: 'k' });
  t.after(() => meter.close());
  assert.equal((await send(meter, { input: 'x'.repeat(LIMITS.run.input * 4) })).status, 429);
  assert.equal(target.seen.length, 0);
});

test('meter: a request with a tool that the provider runs is refused, wherever the tool is declared', async t => {
  const target = await upstream(t, { input_tokens: 1, output_tokens: 1 }), local = [{ type: 'function', name: 'exec_command' }, { type: 'custom', name: 'apply_patch' }, { type: 'tool_search', execution: 'client' }];
  const attempts = {
    'at the top': { tools: [...local, { type: 'web_search', external_web_access: true }] },
    'in the input': { input: [{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'web', tools: [{ type: 'web_search_preview' }] }] }] },
    'searching at the provider': { tools: [{ type: 'tool_search', execution: 'server' }] },
    'unknown': { tools: [{ type: 'something_new' }] },
    'without a type': { tools: [{}] }
  };
  for (const [name, body] of Object.entries(attempts)) {
    const meter = await startMeter({ upstream: target.url, key: 'k' });
    t.after(() => meter.close());
    assert.equal((await send(meter, { input: 'x', ...body })).status, 429, name);
    assert.match(meter.stopped(), /tool/, name);
  }
  assert.equal(target.seen.length, 0);
  const meter = await startMeter({ upstream: target.url, key: 'k' });
  t.after(() => meter.close());
  assert.equal((await send(meter, { tools: local, input: [{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'functions', tools: local }] }] })).status, 200);
});

test('meter: missing usage is counted as an estimate, not as nothing', async t => {
  const target = await upstream(t, null), meter = await startMeter({ upstream: target.url, key: 'k' });
  t.after(() => meter.close());
  await send(meter, { input: 'x'.repeat(3000) });
  assert.ok(meter.used().input >= 1000);
  assert.ok(meter.used().output > 0);
});

test('meter: parallel requests cannot slip past a limit together', async t => {
  const target = await upstream(t, { input_tokens: 1, output_tokens: 1 }), meter = await startMeter({ upstream: target.url, key: 'k' });
  t.after(() => meter.close());
  const replies = await Promise.all(Array.from({ length: LIMITS.run.requests + 10 }, () => send(meter)));
  assert.equal(replies.filter(r => r.status === 200).length, LIMITS.run.requests);
});

test('meter: the total for the whole pilot is shared by all runs', async t => {
  const target = await upstream(t, { input_tokens: 100, output_tokens: 1 }), total = { requests: LIMITS.total.requests - 1, input: 0, output: 0 };
  const meter = await startMeter({ upstream: target.url, key: 'k', total });
  t.after(() => meter.close());
  assert.equal((await send(meter)).status, 200);
  assert.equal((await send(meter)).status, 429);
  assert.equal(total.input, 100);
});

test('a live pilot needs an explicit word, a key of its own and enforced isolation', () => {
  const good = { live: true, confirm: 'spend-up-to-600000-tokens', key: 'k', platform: 'darwin' };
  assert.doesNotThrow(() => checkLive(good));
  for (const change of [{ confirm: undefined }, { confirm: 'yes' }, { key: undefined }, { key: '' }, { platform: 'linux' }]) assert.throws(() => checkLive({ ...good, ...change }), /pilot/i, JSON.stringify(change));
  assert.equal(LIMITS.total.input, 600_000);
});

test('the pilot does not pick up a key that is already in the environment', async () => {
  const source = await fs.readFile(path.join(ROOT, 'scripts/pilot/run.js'), 'utf8');
  assert.ok(!/OPENAI_API_KEY|ANTHROPIC_API_KEY/.test(source));
  assert.deepEqual([...source.matchAll(/process\.env\.(\w+)/g)].map(m => m[1]), ['SKILLBRIDGE_PILOT_KEY']);
});
