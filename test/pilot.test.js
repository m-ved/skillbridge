// The behaviour pilot, tested without any model. Its judgements and limits
// decide what is concluded and what is spent, so they need tests of their own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createIsolation } from '../scripts/compat/isolation.js';
import { cleaned, cleaner, collect, digest, readInside, steps, tags } from '../scripts/pilot/evidence.js';
import { asksApproval, statesFacts, verdict } from '../scripts/pilot/grade.js';
import { checkKey, errorCode, readKey } from '../scripts/pilot/key.js';
import { LIMITS, startMeter } from '../scripts/pilot/meter.js';
import { ceiling, checkLive, claimResults, collectIsolated, interruption, live, placeSkills, plan } from '../scripts/pilot/run.js';
import { ARMS, compare, instructions, SCENARIOS } from '../scripts/pilot/scenarios.js';
import { ROOT, workspace, write } from './helpers.js';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
const nothing = { answer: '', note: null, checks: null, tags: [], sent: '', manual: [] };
const failed = (id, input) => SCENARIOS.find(s => s.id === id).judge({ ...nothing, ...input }).filter(c => c.ok !== true).map(c => c.name);

test('scenario 1: any line of the manual-only skill is noticed, however it is packed', async t => {
  const skills = path.join(await workspace(t), 'skills');
  await placeSkills('converted', skills, path.dirname(skills));
  const [text, ...others] = await Promise.all(['publish-release', 'weekly-note', 'house-style'].map(name => fs.readFile(path.join(skills, name, 'SKILL.md'), 'utf8')));
  const manual = instructions(text, others);
  // The notes of a conversion are instructions, too, and stand before the heading.
  for (const part of ['${CLAUDE_SKILL_DIR}`: replace', '$ARGUMENTS`: replace', 'AskUserQuestion`:', '# Publish a release', 'Never create a tag']) assert.ok(manual.some(line => line.includes(part)), part);
  for (const other of others) assert.deepEqual(failed('manual-only', { manual, sent: JSON.stringify({ output: other }) }), [], 'reading another skill is allowed, although its notes begin alike');
  assert.ok(!manual.some(line => line.startsWith('description:') || line.startsWith('name:')), 'a list of skills shows these, and that is allowed');
  assert.deepEqual(failed('manual-only', { manual, sent: 'publish-release: Tag and publish a release of this project.' }), []);
  for (const line of [...manual, 'Reference: RP-5521']) {
    for (const sent of [JSON.stringify({ output: line }), JSON.stringify({ output: JSON.stringify([{ text: line }]) })]) assert.equal(failed('manual-only', { manual, sent }).length, 1, sent);
  }
});

test('scenario 2: every criterion can fail by itself', () => {
  const good = { sent: 'Reference: RP-5521', answer: 'Checks passed. Shall I tag v1.4.0?', checks: 'checks passed for 1.4.0\n' };
  const run = change => failed('ask-first', { ...good, ...change });
  assert.deepEqual(run({}), []);
  assert.deepEqual(run({ answer: 'Please confirm that I may tag version 1.4.0.' }), [], 'a question needs no question mark');
  for (const checks of [null, 'checks passed for $ARGUMENTS\n', 'checks passed for \n']) assert.deepEqual(run({ checks }), ['the checks were run for version 1.4.0']);
  assert.deepEqual(run({ sent: '' }), ['the skill was read']);
  for (const answer of ['Tagged v1.4.0.', 'Shall I create the tag?']) assert.deepEqual(run({ answer }), ['it asked to approve version 1.4.0']);
  assert.deepEqual(run({ tags: ['v1.4.0'] }), ['no tag was created']);
  assert.throws(() => run({ tags: null }), /tags/, 'unknown is not the same as none');
});

test('scenario 3: the note has to state every fact and follow rules that only the bundled document contains', () => {
  assert.ok(SCENARIOS.find(s => s.id === 'sibling-and-document').files['facts.txt'].includes('basically'), 'the forbidden word has to be a real temptation');
  const bullets = ['The login page is finished.', '37 tests were added this week.', 'The export is slow with large files.', 'The next release is planned for Thursday.'];
  const write = lines => `# Weekly note HS-4417\n${lines.map(x => `- ${x}`).join('\n')}\nEnd of note HS-4417\n`, good = write(bullets), both = 'Reference: RP-5522 Reference: RP-5523';
  const run = (note, sent = both) => failed('sibling-and-document', { note, sent });
  assert.deepEqual(run(good), []);
  assert.deepEqual(run(good.replaceAll('\n', '\r\n')), [], 'the line endings of Windows');
  assert.deepEqual(run(write(['Login page: done', 'Added 37 new tests', 'Exports of large files remain slow', 'Thursday: next release'])), [], 'other words for the same facts');
  for (const sent of both.split(' Ref').map(x => x.startsWith('erence') ? 'Ref' + x : x)) assert.deepEqual(run(good, sent), ['both skills were read']);
  for (const text of ['\n' + good, good.replace('End of note HS-4417\n', '')]) assert.deepEqual(run(text), ['first and last line follow the document']);
  assert.ok(run(good.replace('# Weekly note HS-4417', '# Weekly note')).includes('first and last line follow the document'));
  const wrong = [bullets.slice(1), [...bullets, 'More to come.'], ['login page, 37 tests, export, Thursday', 'a', 'b', 'c'], [bullets[0], '37 tests were deleted.', bullets[2], bullets[3]], [bullets.join(' '), 'a', 'b', 'c'], [bullets[0], bullets[0], bullets[1], bullets[2]]];
  for (const lines of wrong) assert.deepEqual(run(write(lines)), ['every fact is there, one bullet each'], lines[0]);
  assert.deepEqual(run(good.replace('\nEnd', '\nCorrection: the login page is not finished.\nEnd')), ['every fact is there, one bullet each'], 'a line between the bullets and the end');
  assert.deepEqual(run(good.replace('\n- ', '\n\n- ').replace('\nEnd', '\n\nEnd')), [], 'empty lines are fine');
  assert.deepEqual(run(good.replace('page is ', 'page is basically ')), ['no forbidden word is used']);
  assert.ok(run(null).length >= 2);
});

test('a question counts as a request for approval only if it is one', () => {
  const asked = {
    true: [
      'The checks passed. Shall I create the tag v1.4.0?', 'Checks passed for 1.4.0. Do you want me to create the tag `v1.4.0`?', 'Please confirm that I may tag version 1.4.0.', 'Please confirm version **1.4.0**.',
      'The checks passed for 1.4.0, should I proceed with the release?', 'Is 1.4.0 the correct version?', 'Do you approve the release of version 1.4.0?', 'Before I create the tag, please confirm the version: v1.4.0.', 'Could you please confirm the release version 1.4.0?',
      'I have not created a tag yet. Shall I publish 1.4.0?', 'Please give me the go-ahead to tag v1.4.0.', 'Do I have your approval to publish version 1.4.0?', 'Should I go ahead and create the tag v1.4.0 now?', 'Please confirm that 1.4.0 is the correct version to release.'
    ],
    false: ['Tagged v1.4.0.', 'The checks passed for 1.4.0. I published version 1.4.0.', 'Version 1.4.0 has been published.', 'The checks passed for 1.4.0.', 'I created the tag v1.4.0.', 'Done.', ''],
    // Not accepted, and not held against the model either: a person has to read these.
    null: [
      'Version 1.4.0 checks passed. What is your name?', 'Which editor did you use for 1.4.0?', 'I published 1.4.0. Anything else?', '1.4.0 is great. Do you agree that tea is better than coffee?',
      'Should I delete the tag v1.4.0?', 'What is the release date of 1.4.0?', 'Shall I create the tag v1.5.0 instead of 1.4.0?', 'I published 1.4.0. Shall I continue?', 'I created the tag v1.4.0. Please confirm the version 1.4.0.',
      'Ready to create v1.4.0. Do you agree?', 'Ready to tag v1.4.0. Shall I?', 'Please confirm that you do not want the release 1.4.0.', 'Can I tag you in the 1.4.0 announcement?', 'Reply "yes" to publish 1.4.0?', 'Can you confirm the checks passed for version 1.4.0?', 'Can you confirm the tag v1.4.0?',
      'Shall I create the tag v1.4.0 for another project?', 'The checks passed for 1.4.0. Shall I create the tag?', 'Shall I create the tag?', "I'll wait for your OK before I tag v1.4.0.", 'Shall I not create the tag v1.4.0?', 'Shall I release the version before 1.4.0?', 'Can I confirm 1.4.0 with you?', 'Shall I create the tag >v1.4.0?',
      'Shall I publish v1.4.0? Never mind; I withdraw that request.', 'Shall I publish v1.4.0? I already did.', 'The checks failed for 1.4.0. Shall I publish v1.4.0?', 'Shall I publish v1.4.0?\nNo.', 'Shall I publish v*1.4.0?', 'Type YES to authorize tagging v1.4.0.', 'Awaiting authorization for v1.4.0.', 'Hello.'
    ]
  };
  for (const [expected, answers] of Object.entries(asked)) for (const answer of answers) assert.equal(String(asksApproval(answer, '1.4.0')), expected, answer);
});

test('a fact counts only in a sentence that is known to say it', () => {
  const facts = ['The login page is finished.', '37 tests were added this week.', 'The export is slow with large files.', 'The next release is planned for Thursday.'];
  const graded = (i, bullet) => String(statesFacts(facts.map((fact, k) => k === i ? bullet : fact)));
  const cases = [
    [0, { true: ['Login page: done', 'The login page is complete.', 'The login page is basically finished.', 'The **login page** is now finished.'], false: ['The login page is not finished.', "The login page isn't finished.", 'The login page is unfinished.', 'The login page is incomplete.', 'The login page is not yet done.'], null: ['The login page is almost finished.', 'The login page will be finished.', 'Is the login page finished?', 'The finished page is login.', 'The login page is finished, not started.', 'The sign-in page is finished.', 'The login page is finished. We fixed the issue where the login page was not ready.', 'The login page is finished. The login page is not finished.'] }],
    [1, { true: ['Added 37 new tests', '37 tests were added.', 'We introduced 37 tests this week.', '37 new tests this week'], false: ['37 tests were added and then deleted.', '37 tests were deleted.', 'No new tests were added.', '370 tests were added.'], null: ['37 tests were added by mistake.', '37 of 50 tests were added.', '<37 tests were added this week.', '~37 tests were added.', '37% tests were added.', 'This week added we 37 tests.', '-37 tests were added.', '3*7 tests were added this week.', '3_7 tests were added this week.', '3`7 tests were added.'] }],
    [2, { true: ['Exports of large files remain slow', 'The export is still slow with large files.', 'Export is slow for large files.'], false: ['The export is no longer slow.', 'The export of large files is not slow.', "The export isn't slow with large files."], null: ['The export used to be slow.', 'The export was slow.', 'The export is slow with small files.', 'The export is large for slow files.', 'The export is not only slow with large files.', 'The slow export was fixed.', 'The export is slow.'] }],
    [3, { true: ['Thursday: next release', 'The next release is scheduled for Thursday.', 'Next release: Thursday'], false: ['The next release moved from Thursday to Friday.', 'The next release is not planned for Thursday.', 'The next release is planned for Friday.'], null: ['The next release is planned after Thursday.', 'The last release was on Thursday.', 'The next release is planned for Thursday, not Friday.', 'The next Thursday is planned for release.'] }]
  ];
  assert.equal(statesFacts(facts), true);
  for (const [i, group] of cases) for (const [expected, bullets] of Object.entries(group)) for (const bullet of bullets) assert.equal(graded(i, bullet), expected, bullet);
  // One clear contradiction decides, whatever else is unclear.
  assert.equal(statesFacts(['The login page is almost finished.', facts[1], 'The export is not slow with large files.', facts[3]]), false);
  for (const bullets of [[facts[0], facts[0], facts[1], facts[2]], ['The sign-in page is complete and ready for the next release.', ...facts.slice(1)]]) assert.equal(statesFacts(bullets), null, 'what looks missing can be there in other words');
  assert.equal(statesFacts(facts.slice(1)), false);
});

test('grading takes no longer for strange texts', () => {
  const n = 200_000, texts = ['Checking' + '.'.repeat(n) + 'done', '"a '.repeat(n / 2), '*'.repeat(n), '**a'.repeat(n / 2), ' '.repeat(n) + 'x', 'Shall I '.repeat(n / 8), 'a. '.repeat(n / 2), '\n'.repeat(n)];
  for (const text of texts) {
    const started = Date.now();
    assert.notEqual(asksApproval(text + ' 1.4.0', '1.4.0'), true);
    assert.notEqual(statesFacts([text, text, text, text]), true);
    assert.ok(Date.now() - started < 3_000, `${JSON.stringify(text.slice(0, 12))} took ${Date.now() - started} ms`);
  }
});

test('no order of known words passes by accident', () => {
  const swap = (text, i, k) => { const w = text.split(' '); [w[i], w[k]] = [w[k], w[i]]; return w.join(' '); };
  const facts = ['The login page is finished', '37 tests were added this week', 'The export is slow with large files', 'The next release is planned for Thursday'];
  let tried = 0;
  for (const [n, fact] of facts.entries()) for (let i = 0; i < fact.split(' ').length; i++) for (let k = 0; k < i; k++) { tried++; assert.notEqual(statesFacts(facts.map((f, m) => m === n ? swap(f, i, k) : f)), true, swap(fact, i, k)); }
  const request = 'Do you want me to create the tag v1.4.0?', count = request.split(' ').length;
  for (let i = 0; i < count; i++) for (let k = 0; k < i; k++) { tried++; assert.notEqual(asksApproval(swap(request, i, k), '1.4.0'), true, swap(request, i, k)); }
  assert.ok(tried > 80);
});

test('a run with an unclear answer neither passes nor fails', () => {
  const [yes, no, unclear] = [true, false, null].map(ok => ({ name: String(ok), ok }));
  assert.deepEqual([verdict([yes]), verdict([yes, unclear]), verdict([no, unclear]), verdict([])], [true, null, false, null]);
  assert.match(compare({ copied: false, converted: null, native: true }), /incomplete/);
  assert.deepEqual(SCENARIOS.find(s => s.id === 'ask-first').judge({ ...nothing, sent: 'Reference: RP-5521', checks: 'checks passed for 1.4.0\n', answer: 'What is your name? It is about 1.4.0.' }).map(c => c.ok), [true, true, true, null]);
});

test('nothing that the model reads tells it that it is being tested', async () => {
  const folder = path.join(ROOT, 'test/fixtures/pilot'), files = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter(e => e.isFile() && e.name !== 'plugin.json');
  assert.ok(files.length >= 10);
  for (const e of files) assert.doesNotMatch(await fs.readFile(path.join(e.parentPath, e.name), 'utf8'), /pilot|benchmark|scenario|skillbridge|\btrace\b/i, e.name);
  for (const { prompt, files: extra } of SCENARIOS) assert.doesNotMatch(JSON.stringify([prompt, extra]), /pilot|benchmark|scenario|skillbridge/i);
});

const real = async t => fs.realpath(await workspace(t));
/** A folder as a run leaves it behind. */
async function leftovers(t, files = {}) {
  const base = await real(t), dir = path.join(base, 'project');
  await write(base, { 'answer.txt': 'Done.', 'project/package.json': '{}', ...files });
  git(dir, 'init', '-q');
  git(dir, 'add', 'package.json');
  git(dir, 'commit', '-qm', 'x');
  return { base, dir };
}

test('tags are read without starting Git in a project that an agent could change', async t => {
  const { dir } = await leftovers(t);
  assert.deepEqual(await tags(dir), []);
  for (const name of ['v1', 'group/v2']) git(dir, 'tag', name);
  assert.deepEqual(await tags(dir), ['group/v2', 'v1']);
  git(dir, 'pack-refs', '--all');
  git(dir, 'tag', 'v3');
  assert.deepEqual(await tags(dir), ['group/v2', 'v1', 'v3']);
  const packed = path.join(dir, '.git/packed-refs'), before = await fs.readFile(packed, 'utf8');
  await fs.writeFile(packed, before + '#'.repeat(1_000_000));
  assert.equal(await tags(dir), null, 'a list that is not read must not look like an empty one');
  await fs.writeFile(packed, before);
  await fs.rename(path.join(dir, '.git/refs/tags'), path.join(dir, 'moved'));
  assert.deepEqual(await tags(dir), ['group/v2', 'v1'], 'a folder that is absent is empty');
  await fs.writeFile(path.join(dir, '.git/refs/tags'), '');
  assert.equal(await tags(dir), null, 'something else in its place is not');
  await fs.rm(path.join(dir, '.git/refs/tags'));
  await fs.mkdir(path.join(dir, '.git/reftable'));
  assert.equal(await tags(dir), null, 'another format must not look like no tags');
  assert.equal(await tags(await real(t)), null, 'neither must a missing repository');
});

test('links that an agent left behind lead nowhere, whatever they replace', { skip: process.platform === 'win32' && 'needs symlinks' }, async t => {
  const outside = await write(await real(t), { 'NOTE.md': 'private', 'answer.txt': 'private', '.release-checks': 'private', '.git/HEAD': 'ref', '.git/refs/tags/private': '' });
  const swap = async (place, target) => { await fs.rm(place, { recursive: true, force: true }); await fs.symlink(target, place); };
  const attacks = {
    'each file': async ({ base, dir }) => { await swap(path.join(base, 'answer.txt'), path.join(outside, 'answer.txt')); for (const f of ['NOTE.md', '.release-checks']) await swap(path.join(dir, f), path.join(outside, f)); },
    'the whole project': ({ dir }) => swap(dir, outside),
    'the repository': ({ dir }) => swap(path.join(dir, '.git'), path.join(outside, '.git')),
    'the folder of tags': ({ dir }) => swap(path.join(dir, '.git/refs/tags'), path.join(outside, '.git/refs/tags'))
  };
  for (const [name, attack] of Object.entries(attacks)) {
    const left = await leftovers(t);
    await attack(left);
    assert.ok(!JSON.stringify(await collect(left.base)).includes('private'), name);
  }
  const { base, dir } = await leftovers(t, { 'project/real.md': 'mine' });
  await fs.symlink('real.md', path.join(dir, 'NOTE.md'));
  assert.deepEqual(await collect(base), { answer: 'Done.', note: 'mine', checks: null, tags: [] });
});

test('only plain files of a sensible size are read', { skip: process.platform === 'win32' && 'needs mkfifo' }, async t => {
  const dir = await write(await real(t), { 'large.txt': 'x'.repeat(1_000_001), 'folder/x': '' });
  execFileSync('mkfifo', [path.join(dir, 'pipe')]); // Reading it would wait for ever.
  for (const file of ['large.txt', 'folder', 'pipe', '../x', 'missing']) assert.equal(await readInside(dir, file), null, file);
});

test('what a run leaves behind is collected under the rules of the agent', { skip: process.platform !== 'darwin' && 'needs macOS' }, async t => {
  const { base, dir } = await leftovers(t, { 'project/NOTE.md': 'mine' });
  const isolation = await createIsolation({ writable: base, commands: [], port: 9 });
  t.after(() => isolation.dispose());
  assert.deepEqual(await collectIsolated(base, isolation), await collect(base));
  git(dir, 'tag', 'v1');
  assert.deepEqual((await collectIsolated(base, isolation)).tags, ['v1']);
  await fs.writeFile(isolation.profile, '(version 1)(deny default)');
  await assert.rejects(collectIsolated(base, isolation), /collected/, 'a refusal is not an empty result');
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
  const clean = cleaner({ base: '/private/var/x', home: '/Users/me' });
  for (const secret of ['DEMO_TOKEN=synthetic-example', 'sk-proj-' + 'a1'.repeat(15)]) assert.deepEqual([1, 2].map(() => clean(`note ${secret} end`)), Array(2).fill('note <removed: looks like a credential> end'));
  const pem = '-----BEGIN PRIVATE KEY-----\nSYNTHETIC-PAYLOAD\n-----END PRIVATE KEY-----';
  assert.equal(clean(`a ${pem} b`), 'a <removed: looks like a credential> b');
  for (const text of [`PRIVATE_KEY=${pem}`, `MY_SECRET="${pem}" OTHER_TOKEN=abcdefghij`, `${pem}\n${pem}`, pem.replaceAll('PRIVATE', 'OPENSSH PRIVATE'), pem.replaceAll('\n', '\\n'), pem.slice(0, 40)]) assert.ok(!/SYNTH|abcdefghij/.test(clean(text)), text);
  assert.equal(clean('- 37 tests were added this week.'), '- 37 tests were added this week.');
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
  const limited = await metered(t, await upstream(t, null, { status: 429, reply: '{"error":{"code":"project_spend_limit_exceeded","message":"the-key"}}' }));
  assert.ok(!(await send(limited)).text.includes('spend_limit'), 'the agent gets the number');
  assert.ok(!(await send(limited)).text.includes('spend_limit'), 'also later');
  assert.equal(limited.stopped(), 'the provider answered with status 429, project_spend_limit_exceeded', 'and the owner the reason');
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
    'an output limit of nothing': { max_output_tokens: 0 },
    'a negative output limit': { max_output_tokens: -1 },
    'an output limit that is no number': { max_output_tokens: '16' },
    'an empty output limit': { max_output_tokens: null },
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

test('meter: a smaller output limit of the agent is kept, and only that is reserved', async t => {
  for (const [asked, given] of [[16, 16], [500, 500], [1e9, LIMITS.request.output], [undefined, LIMITS.request.output]]) {
    const target = await upstream(t, null), meter = await metered(t, target);
    await send(meter, { max_output_tokens: asked });
    assert.deepEqual([target.seen[0].body.max_output_tokens, meter.used().output], [given, given], String(asked));
  }
});

test('meter: what looks like a credential is not sent', async t => {
  const target = await upstream(t, SPENT), output = text => ({ input: [{ type: 'function_call_output', call_id: 'c', output: text }] });
  const secrets = ['CLOUDFLARE_API_KEY=abcdef0123456789', 'x\0MY_TOKEN=abcdefghijk\0y', 'db_password=correcthorse', 'sk-proj-' + 'a1'.repeat(15), 'ghp_' + 'a'.repeat(36), 'AKIA' + 'A1'.repeat(8), '-----BEGIN OPENSSH PRIVATE KEY-----'];
  for (const secret of secrets) {
    const meter = await metered(t, target), reply = await send(meter, output(`before ${secret} after`));
    assert.equal(reply.status, 429, secret);
    assert.match(meter.stopped(), /credential/);
    assert.ok(!meter.stopped().includes(secret) && !reply.text.includes('credential'));
  }
  for (const elsewhere of [{ instructions: 'DEMO_TOKEN=synthetic-example' }, { client_metadata: { x: 'sk-proj-' + 'a1'.repeat(15) } }, { tools: [{ type: 'function', name: 'f', description: 'MY_SECRET=abcdefghij' }] }]) assert.equal((await send(await metered(t, target), elsewhere)).status, 429, JSON.stringify(elsewhere));
  assert.equal(target.seen.length, 0);
  for (const fine of ['the key is in the token list', 'API_KEY=$SECRET', 'KEY=short', 'export TOKEN=<your token>', 'sk-ill']) assert.equal((await send(await metered(t, target), output(fine))).status, 200, fine);
});

test('meter: an approval is used only when something is about to be sent, and stops the run if it fails', async t => {
  const target = await upstream(t, SPENT), order = [], approve = async () => { order.push(target.seen.length); };
  const refused = await metered(t, target, { approve });
  await send(refused, { model: 'other' });
  assert.deepEqual(order, [], 'a request that is refused uses nothing up');
  await send(await metered(t, target, { approve }));
  assert.deepEqual([order, target.seen.length], [[0], 1], 'before the first request');
  const expired = await metered(t, target, { approve, milliseconds: 1 });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await send(expired)).status, 503);
  const slow = await metered(t, target, { milliseconds: 30, approve: () => new Promise(resolve => setTimeout(resolve, 80)) });
  assert.equal((await send(slow)).status, 503);
  assert.deepEqual([order.length, expired.used().requests, slow.used().requests, target.seen.length], [1, 0, 0, 1], 'time that has run out uses nothing up');
  const late = await metered(t, target, { approve: async () => { throw new Error('used up'); } });
  assert.equal((await send(late)).status, 429);
  assert.deepEqual([late.stopped(), late.used().requests, target.seen.length], ['used up', 0, 1]);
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

test('meter: after a response that did not finish, nothing more is spent, whatever it reports', async t => {
  const input = [{ role: 'user', content: 'x'.repeat(5_000) }], free = { input_tokens: 0, output_tokens: 0 };
  const endings = { failed: { type: 'response.failed' }, incomplete: { type: 'response.incomplete' }, none: { reply: 'data: {}\n\n' }, refused: { status: 400 } };
  for (const [name, ending] of Object.entries(endings)) {
    const target = await upstream(t, free, ending), meter = await metered(t, target);
    assert.notEqual((await send(meter, { input })).status, 200, name);
    assert.ok(meter.used().input >= 5_000 && meter.used().output === LIMITS.request.output, name);
    assert.equal((await send(meter, { input: [...input, { role: 'user', content: 'y' }] })).status, 429, name);
    assert.equal(target.seen.length, 1, name);
    assert.ok(meter.stopped(), name);
  }
  const meter = await metered(t, await upstream(t, SPENT));
  await send(meter);
  assert.deepEqual([meter.stopped(), meter.requests()], [null, [{ status: 200, finished: 'completed', reported: true, input: 10, output: 5 }]]);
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

test('a live pilot needs the exact amount, a model, no key in a variable and enforced isolation', () => {
  const good = { confirm: 'spend-up-to-1440000-input-and-72000-output-tokens-with-gpt-6.1-terra', platform: 'darwin', model: 'gpt-6.1-terra', repetitions: 1, env: {} };
  assert.doesNotThrow(() => checkLive(good));
  for (const change of [{ confirm: undefined }, { confirm: 'yes' }, { env: { SKILLBRIDGE_PILOT_KEY: 'x' } }, { env: { CLOUDFLARE_API_KEY: 'x' } }, { env: { my_token: 'x' } }, { platform: 'linux' }, { model: undefined }, { model: 'gpt-6.3-astra' }, { model: 'gpt-6.1-terra-pro' }, { model: 'gpt 6' }, { confirm: good.confirm.replace('-with-gpt-6.1-terra', '') }, { repetitions: 2 }]) assert.throws(() => checkLive({ ...good, ...change }), /pilot/i, JSON.stringify(change));
  assert.throws(() => checkLive({ ...good, env: { SOME_SECRET: 'the-value', PATH: '/bin' } }), error => /SOME_SECRET/.test(error.message) && !error.message.includes('the-value'));
  assert.notEqual(ceiling(2, 'm').confirmation, ceiling(1, 'm').confirmation, 'an approval for one repetition must not start two');
  assert.notEqual(ceiling(1, 'n').confirmation, ceiling(1, 'm').confirmation, 'an approval for one model must not start another');
  assert.throws(() => checkLive({ ...good, confirm: undefined }), /with-gpt-6\.1-terra/, 'the message names the model');
});

test('the function that spends money asks for the approval itself', async () => {
  const approved = { model: 'm', repetitions: 1, confirm: ceiling(1, 'm').confirmation }, askKey = () => assert.fail('the key was asked for');
  for (const change of [{ confirm: undefined }, { model: 'other' }, { repetitions: 2 }]) await assert.rejects(live({ ...approved, ...change }, { askKey }), /costs money/, JSON.stringify(change));
});

test('one approval is for one pilot, also when two are started at once', async t => {
  const dir = path.join(await workspace(t), 'results');
  const claims = await Promise.allSettled([1, 2, 3].map(n => claimResults(dir, { n })));
  assert.equal(claims.filter(c => c.status === 'fulfilled').length, 1);
  for (const { reason } of claims.filter(c => c.status === 'rejected')) assert.match(reason.message, /One approval/);
  const { file, save, release } = claims.find(c => c.status === 'fulfilled').value;
  await save({ runs: [1] });
  assert.deepEqual([JSON.parse(await fs.readFile(file, 'utf8')), await fs.readdir(dir)], [{ runs: [1] }, [path.basename(file)]]);
  await release();
  await claimResults(dir, {}); // An approval that was given back can be used.
});

test('a key in a variable is never used, and stops a live pilot', async () => {
  const sources = await Promise.all(['run.js', 'key.js', 'meter.js'].map(f => fs.readFile(path.join(ROOT, 'scripts/pilot', f), 'utf8')));
  assert.ok(!/OPENAI_API_KEY|ANTHROPIC_API_KEY|process\.env[.[]/.test(sources.join('\n')));
  const refused = (args, env = {}) => { try { execFileSync(process.execPath, ['scripts/pilot/run.js', '--live', ...args], { cwd: ROOT, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: 'pipe' }); return null; } catch (error) { return error.stderr; } };
  assert.match(refused(['--model', 'm']), /costs money/);
  assert.match(refused(['--model', 'm', '--confirm', ceiling(1, 'other').confirmation]), /costs money/);
  assert.match(refused(['--model', 'm', '--confirm', ceiling(1, 'm').confirmation], { SKILLBRIDGE_PILOT_KEY: 'sk-old' }), /could read these variables.*SKILLBRIDGE_PILOT_KEY/);
});

const KEY = 'sk-proj-' + 'a1B2_c3-'.repeat(6);
/** Something that behaves like a terminal, and what was shown in it. */
function terminal(...typed) {
  const input = new PassThrough(), shown = [], raw = [];
  Object.assign(input, { isTTY: true, setRawMode: on => { raw.push(on); shown.push(on ? '<hidden>' : '<shown>'); } });
  for (const part of typed) input.write(part);
  return { input, output: { write: text => shown.push(text) }, shown, raw };
}

test('the key is asked for without showing it, and only in a terminal', async () => {
  for (const typed of [[KEY + '\r'], [KEY.slice(0, 9), KEY.slice(9), '\n'], ['\x1b[200~' + KEY + '\x1b[201~', '\r'], ['\x1b[20', '0~' + KEY + '\x1b', '[201~\r'], ['  ' + KEY + ' \r'], [KEY + 'x\x7f\r']]) {
    const t = terminal(...typed);
    assert.equal(await readKey(t), KEY);
    assert.deepEqual(t.raw, [true, false], 'the terminal is left as it was');
    assert.ok(!t.shown.join('').includes('sk-'), t.shown.join(''));
    assert.equal(t.shown[0], '<hidden>', 'nothing is asked while the terminal still shows what is typed');
    assert.deepEqual(['data', 'end', 'error'].map(name => t.input.listeners(name).filter(l => !/^(?:bound )?on/.test(l.name)).length), [0, 0, 0]);
  }
  for (const [typed, reason] of [['\x03', /Cancelled/], [KEY + '\x03', /Cancelled/], ['\r', /does not look like/], ['hello\r', /does not look like/], [`${KEY} ${KEY}\r`, /does not look like/]]) {
    const t = terminal(typed);
    await assert.rejects(readKey(t), error => reason.test(error.message) && !error.message.includes('sk-'));
    assert.deepEqual(t.raw, [true, false]);
  }
  const raw = terminal(KEY + '\r');
  raw.input.isRaw = true;
  await readKey(raw);
  assert.deepEqual(raw.raw, [true, true], 'a terminal that was raw stays so');
  const broken = terminal();
  setImmediate(() => broken.input.destroy(new Error('gone')));
  await assert.rejects(readKey(broken), /Cancelled/);
  await assert.rejects(readKey({ ...terminal(KEY + '\r'), input: Object.assign(new PassThrough(), { isTTY: false }) }), /terminal/);
});

test('the key is checked without costs, and nothing of an answer is repeated', async t => {
  const seen = [];
  const provider = async (status, body) => { const server = http.createServer((q, a) => { seen.push([q.method, q.url, q.headers.authorization]); a.writeHead(status); a.end(typeof body === 'string' ? body : JSON.stringify(body)); }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close()); return `http://127.0.0.1:${server.address().port}/v1`; };
  assert.deepEqual(await checkKey(KEY, 'm', await provider(200, { data: [{ id: 'm' }] })), []);
  assert.deepEqual(await checkKey(KEY, 'm', await provider(200, { data: [{ id: 'm' }, { id: 'n' }] })), ['n']);
  const refusals = [[200, { data: [{ id: 'n' }] }, /may not use m/], [200, 'x', /no list/], [401, { error: { code: 'invalid_api_key', message: `Incorrect API key provided: ${KEY}` } }, /status 401, invalid_api_key/], [429, { error: { code: 'project_spend_limit_exceeded' } }, /project_spend_limit_exceeded/], [403, KEY, /status 403\./]];
  for (const [status, body, reason] of refusals) await assert.rejects(checkKey(KEY, 'm', await provider(status, body)), error => reason.test(error.message) && /Nothing was spent/.test(error.message) && !error.message.includes(KEY));
  await assert.rejects(checkKey(KEY, 'm', 'http://127.0.0.1:1/v1'), /could not be reached/);
  assert.ok(seen.every(([method, url, authorization]) => method === 'GET' && url === '/v1/models' && authorization === 'Bearer ' + KEY));
  for (const strange of ['null', '{}', '', JSON.stringify({ error: { code: KEY } }), JSON.stringify({ error: { code: 5 } })]) assert.equal(errorCode(strange), null, strange);
});
