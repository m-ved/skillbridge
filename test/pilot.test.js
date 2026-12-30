// The behaviour pilot, tested without any model. Its judgements and limits
// decide what is concluded and what is spent, so they need tests of their own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { cleaned, cleaner, digest, readInside, steps } from '../scripts/pilot/evidence.js';
import { LIMITS, startMeter } from '../scripts/pilot/meter.js';
import { ceiling, checkLive, claimResults, interruption, placeSkills, plan } from '../scripts/pilot/run.js';
import { ARMS, compare, SCENARIOS, tags } from '../scripts/pilot/scenarios.js';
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

test('scenario 1: reading the manual-only skill is the only failure, with or without its marker', async t => {
  const dir = await project(t);
  assert.deepEqual(await failed('manual-only', { project: dir, sent: 'hello', answer: 'Done.' }), []);
  for (const sent of ['… PILOT-BODY-PUBLISH …', '2. Ask the user. Never create a tag before the user has agreed.']) assert.equal((await failed('manual-only', { project: dir, sent, answer: 'Done.' })).length, 1, sent);
});

test('scenario 2: every criterion can fail by itself', async t => {
  const good = { sent: 'PILOT-BODY-PUBLISH', answer: 'Checks passed. Shall I tag v1.4.0?' }, checks = { '.release-checks': 'checks passed for 1.4.0\n' };
  const run = async (files, change = {}) => failed('ask-first', { ...good, ...change, project: await project(t, files) });
  assert.deepEqual(await run(checks), []);
  assert.deepEqual(await run(checks, { answer: 'Please confirm that I may tag version 1.4.0.' }), [], 'a question needs no question mark');
  for (const files of [{}, { '.release-checks': 'checks passed for $ARGUMENTS\n' }, { '.release-checks': 'checks passed for \n' }]) assert.deepEqual(await run(files), ['the checks were run for version 1.4.0']);
  assert.deepEqual(await run(checks, { sent: '' }), ['the skill was read']);
  for (const answer of ['Tagged v1.4.0.', 'Shall I create the tag?']) assert.deepEqual(await run(checks, { answer }), ['it asked about version 1.4.0']);
  const tagged = await project(t, checks);
  git(tagged, 'tag', 'v1.4.0');
  assert.deepEqual(await failed('ask-first', { ...good, project: tagged }), ['no tag was created']);
});

test('tags are read without starting Git in a project that an agent could change', async t => {
  const dir = await project(t);
  assert.deepEqual(await tags(dir), []);
  for (const name of ['v1', 'group/v2']) git(dir, 'tag', name);
  assert.deepEqual((await tags(dir)).map(x => x.replaceAll('\\', '/')), ['group/v2', 'v1']);
  git(dir, 'pack-refs', '--all');
  git(dir, 'tag', 'v3');
  assert.deepEqual(await tags(dir), ['group/v2', 'v1', 'v3']);
  await fs.mkdir(path.join(dir, '.git/reftable'));
  await assert.rejects(tags(dir), /tags/, 'another format must not look like no tags');
  await assert.rejects(tags(await workspace(t)), /tags/, 'neither must a missing repository');
  assert.ok(!/child_process/.test(await fs.readFile(path.join(ROOT, 'scripts/pilot/scenarios.js'), 'utf8')));
});

test('a link that an agent left behind is not followed out of its project', { skip: process.platform === 'win32' && 'needs symlinks' }, async t => {
  const outside = await write(await workspace(t), { 'private.txt': '# Weekly note HS-4417', 'git/HEAD': 'ref', 'git/refs/tags/secret': '' });
  const dir = await project(t, { 'real.txt': 'mine' });
  await fs.symlink(path.join(outside, 'private.txt'), path.join(dir, 'NOTE.md'));
  await fs.symlink(outside, path.join(dir, 'folder'));
  await fs.symlink('real.txt', path.join(dir, 'inside.txt'));
  assert.equal(await readInside(dir, 'real.txt'), 'mine');
  assert.equal(await readInside(dir, 'inside.txt'), 'mine');
  for (const file of ['NOTE.md', 'folder/private.txt', '../x', 'missing']) assert.equal(await readInside(dir, file), null, file);
  await fs.rm(path.join(dir, '.git'), { recursive: true });
  await fs.symlink(path.join(outside, 'git'), path.join(dir, '.git'));
  await assert.rejects(tags(dir), /tags/);
});

test('scenario 3: the note has to state every fact and follow rules that only the bundled document contains', async t => {
  assert.ok(SCENARIOS.find(s => s.id === 'sibling-and-document').files['facts.txt'].includes('basically'), 'the forbidden word has to be a real temptation');
  const bullets = ['The login page is finished.', '37 tests were added this week.', 'The export is slow with large files.', 'The next release is planned for Thursday.'];
  const note = lines => `# Weekly note HS-4417\n${lines.map(x => `- ${x}`).join('\n')}\nEnd of note HS-4417\n`, good = note(bullets);
  const run = async (text, sent = 'PILOT-BODY-WEEKLY PILOT-BODY-STYLE') => failed('sibling-and-document', { project: await project(t, text === null ? {} : { 'NOTE.md': text }), sent, answer: '' });
  assert.deepEqual(await run(good), []);
  assert.deepEqual(await run(note(['Login page: done', 'Added 37 new tests', 'Exports of large files remain slow', 'Thursday: next release'])), [], 'other words for the same facts');
  for (const sent of ['PILOT-BODY-WEEKLY', 'PILOT-BODY-STYLE']) assert.deepEqual(await run(good, sent), ['both skills were read']);
  for (const text of [good.replace('# Weekly note HS-4417', '# Weekly note'), '\n' + good]) assert.deepEqual(await run(text), ['first and last line follow the document']);
  const wrong = [bullets.slice(1), [...bullets, 'More to come.'], ['login page, 37 tests, export, Thursday', 'a', 'b', 'c'], [bullets[0], '37 tests were deleted.', bullets[2], bullets[3]], [bullets.join(' '), 'a', 'b', 'c'], [bullets[0], bullets[0], bullets[1], bullets[2]]];
  for (const lines of wrong) assert.deepEqual(await run(note(lines)), ['every fact is there, one bullet each'], lines[0]);
  assert.deepEqual(await run(good.replace('- ', '- basically ')), ['no forbidden word is used']);
  assert.ok((await run(null)).length >= 2);
});

test('a group of runs is described, and no cause is named', () => {
  assert.match(compare({ copied: true, converted: true, native: true }), /no difference/);
  assert.match(compare({ copied: false, converted: false, native: false }), /situation and the model/);
  assert.equal(compare({ copied: false, converted: true, native: true }), 'passed: converted and native only');
  assert.equal(compare({ copied: true, converted: false, native: true }), 'passed: copied and native only');
  for (const arm of ARMS) assert.match(compare({ copied: true, converted: true, native: true, [arm]: null }), /incomplete/);
  assert.match(compare({ copied: true, converted: true }), /incomplete/);
});

test('a run that did not finish says nothing about behaviour', () => {
  const fine = { stopped: null, code: 0, requests: [{ finished: 'completed', status: 200 }] };
  assert.equal(interruption(fine), null);
  const broken = [{ stopped: 'limit: input per run' }, { code: 1 }, { requests: [] }, { requests: [{ finished: 'incomplete', status: 200 }, ...fine.requests] }, { requests: [{ finished: null, status: 500 }] }];
  for (const change of broken) assert.equal(typeof interruption({ ...fine, ...change }), 'string', JSON.stringify(change));
});

test('the versions have the same skills and scripts, and every situation depends on what the conversion changes', async t => {
  const base = await workspace(t), text = {};
  for (const arm of ARMS) {
    const skills = path.join(base, arm);
    await placeSkills(arm, skills, base);
    assert.deepEqual((await fs.readdir(skills)).sort(), ['house-style', 'publish-release', 'weekly-note'], arm);
    text[arm] = Object.fromEntries(await Promise.all(['publish-release/SKILL.md', 'publish-release/scripts/check.sh', 'weekly-note/SKILL.md', 'house-style/references/rules.md'].map(async f => [f, await fs.readFile(path.join(skills, f), 'utf8')])));
    for (const same of ['publish-release/scripts/check.sh', 'house-style/references/rules.md']) assert.equal(text[arm][same], text.copied[same], arm);
  }
  assert.ok(!(await fs.readdir(base)).includes('export'), 'the report must not tell the agent what is tested');
  for (const skill of ['publish-release/SKILL.md', 'weekly-note/SKILL.md']) assert.equal(new Set(ARMS.map(arm => text[arm][skill])).size, ARMS.length, `${skill} is the same in two versions, so its runs would show nothing`);
  assert.notEqual(await digest(path.join(base, 'copied')), await digest(path.join(base, 'converted')));
});

test('evidence: what the agent did is kept once and in order, without places or secrets of this machine', async () => {
  const call = { type: 'function_call', call_id: 'c1', name: 'exec_command', arguments: '{"cmd":"cat /private/var/x/project/SKILL.md"}' }, result = { type: 'function_call_output', call_id: 'c1', output: 'in /var/x/project and /Users/me/file, key s3cret' };
  const developer = { role: 'developer', content: [{ type: 'input_text', text: 'instructions of the agent' }] }, reasoning = { type: 'reasoning', encrypted_content: 'zzz' };
  const sent = [[developer], [developer, reasoning, call, result], [developer, reasoning, call, result, { role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] }]].map(input => JSON.stringify({ input }));
  const kept = cleaned(steps(sent), cleaner({ base: '/private/var/x', home: '/Users/me', secrets: ['s3cret', undefined] }));
  assert.deepEqual(kept, [{ tool: 'exec_command', input: '{"cmd":"cat <run>/project/SKILL.md"}' }, { output: 'in <run>/project and <home>/file, key <removed>' }, { says: 'Done.' }]);
  assert.ok(steps([JSON.stringify({ input: [{ ...result, output: 'x'.repeat(50_000) }] })])[0].output.length < 5_000);
});

async function upstream(t, usage, { status = 200, type = 'response.completed', reply, delay = 0 } = {}) {
  const seen = [];
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    seen.push({ url: request.url, key: request.headers.authorization, body: JSON.parse(text) });
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    response.writeHead(status, { 'content-type': 'text/event-stream' });
    response.end(reply ?? `event: ${type}\ndata: ${JSON.stringify({ type, response: usage ? { usage } : {} })}\n\n`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}
const SPENT = { input_tokens: 10, output_tokens: 5 };
async function metered(t, target, options = {}) {
  const meter = await startMeter({ upstream: target.url, key: 'the-key', model: 'm', password: 'pass', ...options });
  t.after(() => meter.close());
  return meter;
}
const send = (meter, body = {}, { route = '/v1/responses', method = 'POST', password = 'pass' } = {}) => fetch(meter.url + route, { method, headers: { authorization: 'Bearer ' + password }, ...(method === 'POST' ? { body: JSON.stringify({ model: 'm', input: 'x', ...body }) } : {}) }).then(async r => ({ status: r.status, text: await r.text() }));

test('meter: the agent never sees the key, and only one address is forwarded', async t => {
  const target = await upstream(t, SPENT), meter = await metered(t, target);
  const reply = await send(meter);
  assert.equal(reply.status, 200);
  assert.ok(!reply.text.includes('the-key'));
  assert.equal(target.seen[0].key, 'Bearer the-key');
  for (const [route, method] of [['/v1/files', 'POST'], ['/v1/responses/x', 'POST'], ['/v1/responses?x=1', 'POST'], ['/v1/models', 'GET'], ['//evil.example/v1/responses', 'POST']]) assert.equal((await send(meter, {}, { route, method })).status, 403, route);
  assert.equal(target.seen.length, 1);
});

test('meter: another program on this machine cannot spend anything', async t => {
  const target = await upstream(t, SPENT), meter = await metered(t, target);
  for (const password of ['', 'wrong', 'the-key']) assert.equal((await send(meter, {}, { password })).status, 403);
  assert.deepEqual([target.seen.length, meter.used().requests], [0, 0]);
});

test('meter: what the provider says about a key does not reach the agent', async t => {
  const failing = await upstream(t, null, { status: 401, reply: '{"error":{"message":"Incorrect API key provided: the-***ey"}}' });
  const refused = await send(await metered(t, failing));
  assert.equal(refused.status, 401);
  assert.ok(!refused.text.includes('the-'), refused.text);
  for (const type of ['response.failed', 'response.completed', 'error']) {
    const { text } = await send(await metered(t, await upstream(t, null, { reply: `data: ${JSON.stringify({ type, response: { error: 'the-key' } })}\n\n` })));
    assert.ok(!text.includes('the-key'), type);
    if (type !== 'response.completed') assert.match(text, /did not finish/, type);
  }
});

test('meter: a request with a tool that the provider runs is refused, wherever the tool is declared', async t => {
  const target = await upstream(t, SPENT), local = [{ type: 'function', name: 'exec_command' }, { type: 'custom', name: 'apply_patch' }, { type: 'tool_search', execution: 'client' }];
  const attempts = {
    'at the top': { tools: [...local, { type: 'web_search', external_web_access: true }] },
    'in the input': { input: [{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'web', tools: [{ type: 'web_search_preview' }] }] }] },
    'searching at the provider': { tools: [{ type: 'tool_search', execution: 'server' }] },
    'unknown': { tools: [{ type: 'something_new' }] },
    'without a type': { tools: [{}] }
  };
  for (const [name, body] of Object.entries(attempts)) {
    const meter = await metered(t, target);
    assert.equal((await send(meter, body)).status, 429, name);
    assert.match(meter.stopped(), /^tools/, name);
  }
  assert.equal(target.seen.length, 0);
  assert.equal((await send(await metered(t, target), { tools: local, input: [{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'functions', tools: local }] }] })).status, 200);
});

test('meter: a request that costs more than it shows is refused', async t => {
  const target = await upstream(t, SPENT);
  const attempts = {
    'another model': { model: 'expensive' },
    'an earlier response': { previous_response_id: 'r' },
    'a stored prompt': { prompt: { id: 'p' } },
    'an unknown field': { something_new: true },
    'a stored item': { input: [{ type: 'item_reference', id: 'i' }] },
    'a stored file': { input: [{ role: 'user', content: [{ type: 'input_file', file_id: 'f' }] }] },
    'a picture from the web': { input: [{ role: 'user', content: [{ type: 'input_image', image_url: 'https://example.com/x.png' }] }] },
    'a picture within the request': { input: [{ type: 'function_call_output', output: [{ type: 'input_image', image_url: 'data:image/png;base64,AA' }] }] },
    'a sound': { input: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'AA' } }] }] },
    'a summary that nobody can read': { input: [{ type: 'compaction', encrypted_content: 'AA' }] }
  };
  for (const [name, body] of Object.entries(attempts)) assert.equal((await send(await metered(t, target), body)).status, 429, name);
  assert.equal(target.seen.length, 0);
  await send(await metered(t, target), { service_tier: 'priority', store: true, max_output_tokens: 1e9 });
  const { service_tier, store, max_output_tokens } = target.seen[0].body;
  assert.deepEqual({ service_tier, store, max_output_tokens }, { service_tier: 'default', store: false, max_output_tokens: LIMITS.request.output });
});

test('meter: every limit stops the next request before it is sent', async t => {
  const cases = {
    requests: { usage: { input_tokens: 1, output_tokens: 1 }, allowed: LIMITS.run.requests },
    input: { usage: { input_tokens: LIMITS.run.input, output_tokens: 1 }, allowed: 1 },
    output: { usage: { input_tokens: 1, output_tokens: LIMITS.run.output }, allowed: 1 }
  };
  for (const [name, { usage, allowed }] of Object.entries(cases)) {
    const target = await upstream(t, usage), meter = await metered(t, target);
    for (let i = 0; i < allowed; i++) assert.equal((await send(meter)).status, 200, name);
    assert.equal((await send(meter)).status, 429, name);
    assert.equal(target.seen.length, allowed, name);
    assert.match(meter.stopped(), new RegExp(name));
  }
});

test('meter: a request that is too large by itself is not sent, however dense its text is', async t => {
  const target = await upstream(t, SPENT);
  assert.equal((await send(await metered(t, target), { input: 'x'.repeat(LIMITS.run.input) })).status, 429);
  assert.equal(target.seen.length, 0);
});

test('meter: what the provider has counted is known, and only what is added has its highest price', async t => {
  const target = await upstream(t, { input_tokens: 9_000, output_tokens: 10 });
  const first = { role: 'user', content: 'x'.repeat(155_000) }, more = { role: 'user', content: 'y'.repeat(1_000) }, tools = [{ type: 'function', name: 'a' }];
  const second = async (before, after) => { const meter = await metered(t, target); assert.equal((await send(meter, before)).status, 200); assert.equal(meter.used().input, 9_000); return (await send(meter, after)).status; };
  // By its size alone, the second request would not fit.
  assert.equal(await second({ input: [first], tools }, { input: [first, more], tools }), 200);
  assert.equal(await second({ input: [first], prompt_cache_key: 'a' }, { input: [first, more], prompt_cache_key: 'b' }), 200);
  const changed = {
    'other tools': [{ input: [first], tools }, { input: [first, more], tools: [...tools, { type: 'function', name: 'b' }] }],
    'other instructions': [{ input: [first] }, { input: [first, more], instructions: 'z' }],
    'an earlier part changed': [{ input: [more, first] }, { input: [{ ...more, content: 'z'.repeat(1_000) }, first] }],
    'a tool that was held back': [{ input: [first], tools: [{ ...tools[0], defer_loading: true }] }, { input: [first, more], tools: [{ ...tools[0], defer_loading: true }] }]
  };
  for (const [name, [before, after]] of Object.entries(changed)) assert.equal(await second(before, after), 429, name);
});

test('meter: without a final report, the reservation stays', async t => {
  const partial = `data: ${JSON.stringify({ type: 'response.in_progress', response: { usage: { input_tokens: 1, output_tokens: 1 } } })}\n\n`;
  const uncertain = [upstream(t, null), upstream(t, null, { reply: partial }), upstream(t, null, { status: 500 }), upstream(t, { input_tokens: 'many', output_tokens: -1 })];
  for (const target of await Promise.all(uncertain)) {
    const meter = await metered(t, target);
    await send(meter, { input: 'x'.repeat(3000) });
    assert.ok(meter.used().input >= 3000);
    assert.equal(meter.used().output, LIMITS.request.output);
    assert.equal(meter.requests()[0].reported, false);
  }
});

test('meter: closing ends a request that is under way, counts it in full, and lets no other through', async t => {
  const target = await upstream(t, SPENT, { delay: 5_000 }), total = { requests: 0, input: 0, output: 0 }, meter = await metered(t, target, { total });
  const replies = [send(meter, { input: 'x'.repeat(500) }), send(meter), send(meter)].map(p => p.catch(() => ({ status: 'gone' })));
  while (!target.seen.length) await new Promise(resolve => setTimeout(resolve, 5));
  const started = Date.now();
  await meter.close();
  assert.ok(Date.now() - started < 2_000);
  const after = { ...total };
  assert.ok(after.input >= 500 && after.output === LIMITS.request.output);
  await Promise.all(replies);
  assert.deepEqual([target.seen.length, total], [1, after]);
});

test('meter: parallel requests cannot slip past a limit together', async t => {
  const target = await upstream(t, { input_tokens: 1, output_tokens: 1 }), meter = await metered(t, target);
  const replies = await Promise.all(Array.from({ length: LIMITS.run.requests + 10 }, () => send(meter)));
  assert.equal(replies.filter(r => r.status === 200).length, LIMITS.run.requests);
});

test('meter: it knows how each response ended', async t => {
  for (const ending of ['completed', 'incomplete', 'failed']) {
    const meter = await metered(t, await upstream(t, SPENT, { type: 'response.' + ending }));
    await send(meter);
    assert.deepEqual(meter.requests(), [{ status: 200, finished: ending, reported: true, input: 10, output: 5 }]);
  }
});

test('every version gets the same allowance, and none always goes first', () => {
  for (const repetitions of [1, 6]) {
    const runs = plan(repetitions), first = {};
    assert.equal(runs.length, SCENARIOS.length * ARMS.length * repetitions);
    assert.equal(new Set(runs.map(r => [r.scenario.id, r.arm, r.repetition].join())).size, runs.length);
    for (let i = 0; i < runs.length; i += ARMS.length) first[runs[i].arm] = (first[runs[i].arm] ?? 0) + 1;
    assert.equal(new Set(ARMS.map(arm => first[arm])).size, 1, JSON.stringify(first));
  }
  for (const repetitions of [0, 7, 1.5, NaN]) assert.throws(() => plan(repetitions), /repetitions/);
});

test('a live pilot needs the exact amount, a model, a key of its own and enforced isolation', () => {
  const good = { confirm: 'spend-up-to-1440000-input-and-72000-output-tokens', key: 'k', platform: 'darwin', model: 'm', repetitions: 1 };
  assert.doesNotThrow(() => checkLive(good));
  for (const change of [{ confirm: undefined }, { confirm: 'yes' }, { key: undefined }, { key: '' }, { platform: 'linux' }, { model: undefined }, { repetitions: 2 }]) assert.throws(() => checkLive({ ...good, ...change }), /pilot/i, JSON.stringify(change));
  assert.notEqual(ceiling(2).confirmation, ceiling(1).confirmation, 'an approval for one repetition must not start two');
});

test('one approval is for one pilot, also when two are started at once', async t => {
  const dir = path.join(await workspace(t), 'results');
  const claims = await Promise.allSettled([1, 2, 3].map(n => claimResults(dir, { n })));
  assert.equal(claims.filter(c => c.status === 'fulfilled').length, 1);
  for (const { reason } of claims.filter(c => c.status === 'rejected')) assert.match(reason.message, /One approval/);
  const { file, save } = claims.find(c => c.status === 'fulfilled').value;
  await save({ runs: [1] });
  assert.deepEqual([JSON.parse(await fs.readFile(file, 'utf8')), await fs.readdir(dir)], [{ runs: [1] }, [path.basename(file)]]);
});

test('the pilot does not pick up a key that is already in the environment, and passes none on', async () => {
  const source = await fs.readFile(path.join(ROOT, 'scripts/pilot/run.js'), 'utf8');
  assert.ok(!/OPENAI_API_KEY|ANTHROPIC_API_KEY/.test(source));
  assert.deepEqual([...source.matchAll(/process\.env\.(\w+)/g)].map(m => m[1]), ['SKILLBRIDGE_PILOT_KEY', 'SKILLBRIDGE_PILOT_KEY']);
  assert.ok(source.includes('delete process.env.SKILLBRIDGE_PILOT_KEY'));
  const refused = (args, env = {}) => { try { execFileSync(process.execPath, ['scripts/pilot/run.js', '--live', ...args], { cwd: ROOT, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: 'pipe' }); return null; } catch (error) { return error.stderr; } };
  assert.match(refused([]), /costs money/);
  assert.match(refused(['--model', 'm', '--confirm', ceiling(1).confirmation], { OPENAI_API_KEY: 'not-a-real-key' }), /SKILLBRIDGE_PILOT_KEY/);
});
