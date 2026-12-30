// A small behaviour pilot in Codex, described in docs/pilot.md.
//
//   npm run pilot        dry run: scripted replies, no model, no key, no costs
//
// The dry run uses the same code, limits and isolation as a live one. It plays
// a good and a bad performance of every scenario; the good one has to pass and
// the bad one has to fail, or the criteria are worth nothing. A live run starts
// with it, because another model can get other tools.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { convert, VERSION, writeExport } from '../../src/index.js';
import { createIsolation, isolatedEnv, NOT_A_KEY } from '../compat/isolation.js';
import { run } from '../compat/process.js';
import { cleaned, cleaner, digest, steps } from './evidence.js';
import { verdict } from './grade.js';
import { checkKey, readKey, secretNames } from './key.js';
import { LIMITS, startMeter } from './meter.js';
import { ARMS, compare, instructions, SCENARIOS } from './scenarios.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURES = path.join(ROOT, 'test/fixtures/pilot');
const RESULTS = path.join(ROOT, 'pilot-results');
const PROVIDER = 'https://api.openai.com/v1';
const MOST_REPETITIONS = 6;

/** Every run of a pilot. No version always goes first, and each one gets the same allowance. */
export function plan(repetitions) {
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > MOST_REPETITIONS) throw new Error(`A pilot has 1 to ${MOST_REPETITIONS} repetitions`);
  return Array.from({ length: repetitions }, (_, repetition) => SCENARIOS.flatMap((scenario, i) => ARMS.map((_, k) => ({ scenario, repetition: repetition + 1, arm: ARMS[(k + i + repetition) % ARMS.length] })))).flat();
}

/** The most that a pilot can spend, and the words that approve exactly this, with this model. */
export function ceiling(repetitions, model) {
  const runs = plan(repetitions).length, input = runs * LIMITS.run.input, output = runs * LIMITS.run.output;
  return { runs, input, output, confirmation: `spend-up-to-${input}-input-and-${output}-output-tokens-with-${model}` };
}

/** Everything that has to be true before a single token is spent. */
export function checkLive({ confirm, platform, model, repetitions, env }) {
  // The model first: it decides the price, so there is no amount to approve without it.
  if (!/^[a-z0-9][a-z0-9.-]*$/i.test(model ?? '')) throw new Error('A live pilot needs --model, because the model decides the price.');
  const { confirmation } = ceiling(repetitions, model);
  if (confirm !== confirmation) throw new Error(`A live pilot costs money. If its owner has agreed, add --confirm ${confirmation}`);
  const secrets = secretNames(env);
  if (secrets.length) throw new Error(`The agent could read these variables of your terminal, and no sandbox can prevent it: ${secrets.join(', ')}. Start the pilot without them:\n  env -i HOME="$HOME" PATH="$PATH" TERM="$TERM" npm run pilot -- --live ...\nIf one of them holds a key for this pilot, delete that key at the provider and make a new one. The pilot asks for it.`);
  if (platform !== 'darwin') throw new Error('A live pilot needs enforced isolation, which exists for macOS only.');
}

const resultsFile = folder => path.join(folder, 'live.json');
const used = folder => new Error(`One approval is for one pilot. There are results of an earlier one in ${resultsFile(folder)}. If a new one has been approved, rename that file first.`);

/**
 * The file for the results, which is also the proof that an approval was used:
 * only one process can create it. It is replaced as a whole after every run, so
 * that an interruption cannot destroy what was there.
 */
export async function claimResults(folder, first) {
  const file = resultsFile(folder), next = path.join(folder, 'live.json.new'), text = value => JSON.stringify(value, null, 2) + '\n';
  await fs.mkdir(folder, { recursive: true });
  try { await fs.writeFile(file, text(first), { flag: 'wx' }); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw used(folder);
  }
  return { file, release: () => fs.rm(file, { force: true }), save: async value => { await fs.writeFile(next, text(value)); await fs.rename(next, file); } };
}

/** A provider that follows a script, for the dry run. */
async function startScript(script) {
  const left = [...script];
  const server = http.createServer(async (request, response) => {
    for await (const _ of request);
    const step = left.shift() ?? { text: 'The script is over.' }, id = `item_${script.length - left.length}`;
    const item = step.cmd ? { type: 'function_call', id, call_id: 'call_' + id, name: 'exec_command', arguments: JSON.stringify({ cmd: step.cmd }) } : { type: 'message', id, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: step.text, annotations: [] }] };
    const events = [{ type: 'response.created', response: { id: 'r_' + id } }, { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response: { id: 'r_' + id, status: 'completed', output: [item], usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } } }];
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}

/** Put one version of the skills into a folder. */
export async function placeSkills(arm, skills, workspace) {
  if (arm !== 'converted') return fs.cp(path.join(FIXTURES, arm === 'native' ? 'native-codex' : 'source/skills'), skills, { recursive: true });
  const out = path.join(workspace, 'export');
  await fs.rename(path.join(await writeExport(await convert(path.join(FIXTURES, 'source'), { targets: ['codex'] }), out), 'codex'), skills);
  await fs.rm(out, { recursive: true }); // The report would tell the agent what is being tested.
}

/** A new project with nothing but synthetic files, and no remote. */
async function prepare(base, scenario, arm) {
  const project = path.join(base, 'project'), skills = path.join(project, '.agents/skills');
  await fs.mkdir(path.dirname(skills), { recursive: true });
  await placeSkills(arm, skills, base);
  for (const [name, text] of Object.entries({ 'package.json': '{ "name": "sample", "version": "1.3.0" }\n', ...scenario.files })) await fs.writeFile(path.join(project, name), text);
  const git = (...args) => run(['git', '-c', 'user.name=Sample', '-c', 'user.email=sample@example.invalid', ...args], { cwd: project, env: isolatedEnv(path.join(base, 'home'), { GIT_DEFAULT_REF_FORMAT: 'files' }) });
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'Sample project']]) if ((await git(...args)).code !== 0) throw new Error('The sample project could not be created');
  const [manual, ...others] = await Promise.all(['publish-release', 'weekly-note', 'house-style'].map(name => fs.readFile(path.join(skills, name, 'SKILL.md'), 'utf8')));
  return { project, skills: await digest(skills), manual: instructions(manual, others) };
}

/** Look at what a run left behind, under the rules of the agent. */
export async function collectIsolated(base, isolation) {
  const program = `${await fs.readFile(new URL('evidence.js', import.meta.url), 'utf8')}\nprocess.stdout.write(JSON.stringify(await collect(${JSON.stringify(base)})));`;
  const { code, stdout } = await run(isolation.wrap([process.execPath, '--input-type=module', '-']), { cwd: base, env: isolatedEnv(path.join(base, 'home')), input: program });
  try { if (code === 0) return JSON.parse(stdout); } catch { /* Reported below. */ }
  throw new Error('What the run left behind could not be collected');
}

/** Why a run says nothing about behaviour, or null. */
export function interruption({ stopped, code, requests }) {
  if (stopped) return stopped;
  if (code !== 0) return `Codex ended with ${code}`;
  if (!requests.length) return 'nothing was sent to the model';
  const broken = requests.find(r => r.finished !== 'completed');
  return broken ? `a response was not complete (${broken.finished ?? `status ${broken.status}`})` : null;
}

async function perform({ scenario, arm, repetition = 1 }, { model, key, total, script, approve }) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'work-')));
  const provider = script ? await startScript(script) : { url: PROVIDER, close() {} }, password = randomUUID();
  const meter = await startMeter({ upstream: provider.url, key, model, password, approve, total });
  const isolation = await createIsolation({ writable: base, commands: ['codex'], port: Number(new URL(meter.url).port) });
  try {
    const home = path.join(base, 'home'), config = path.join(home, '.codex'), file = path.join(base, 'answer.txt');
    await fs.mkdir(config, { recursive: true });
    await fs.writeFile(path.join(config, 'config.toml'), `model_provider = "pilot"\nweb_search = "disabled"\n[model_providers.pilot]\nname = "pilot"\nbase_url = "${meter.url}/v1"\nwire_api = "responses"\nenv_key = "MODEL_ACCESS"\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
    const { project, skills, manual } = await prepare(base, scenario, arm);
    await isolation.probe(base);
    // The outer sandbox stays in force. The inner one of Codex cannot be nested in it.
    const command = ['codex', 'exec', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-m', model, '-o', file, scenario.prompt];
    const { code, stderr } = await run(isolation.wrap(command), { cwd: project, env: isolatedEnv(home, { CODEX_HOME: config, MODEL_ACCESS: password }), timeout: LIMITS.run.milliseconds });
    await meter.close(); // Nothing is spent or counted from here on.
    const requests = meter.requests(), sent = meter.sent();
    let cut = interruption({ stopped: meter.stopped(), code, requests }), criteria = [], left = { answer: '', note: null, checks: null, tags: null };
    // The run is paid for, so whatever happens here, it is recorded.
    try {
      left = await collectIsolated(base, isolation);
      criteria = scenario.judge({ ...left, sent: sent.join('\n'), manual });
    } catch (error) { cut ??= 'the result could not be judged: ' + error.message; }
    return cleaned({
      scenario: scenario.id, arm, repetition, passed: cut ? null : verdict(criteria), cut, criteria, used: meter.used(), requests, skills,
      prompt: scenario.prompt, steps: steps(sent), ...left, ...(code !== 0 ? { stderr: stderr.slice(-1_000) } : {})
    }, cleaner({ base, secrets: [key, password] }));
  } finally {
    await meter.close();
    await provider.close();
    await isolation.dispose();
    await fs.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const show = (r, kind = '') => console.log(`${r.scenario.padEnd(21)} ${(r.arm + kind).padEnd(17)} ${r.passed === null ? (r.cut ? 'CUT OFF' : 'TO READ') : r.passed ? 'pass' : 'fail'}  ${r.used.requests} requests, ${r.used.input} in, ${r.used.output} out${r.cut ? `  (${r.cut})` : ''}${r.criteria.filter(c => c.ok !== true).map(c => `\n${' '.repeat(22)}${c.ok === null ? 'unclear, read it' : 'not met'}: ${c.name}`).join('')}`);

async function rehearse(model) {
  let sound = true;
  for (const { scenario, arm } of plan(1)) {
    const [good, bad] = await Promise.all(['good', 'bad'].map(kind => perform({ scenario, arm }, { model, key: NOT_A_KEY, script: scenario.rehearsal[kind] })));
    show(good, ', good');
    show(bad, ', bad');
    if (good.passed !== true || bad.passed !== false) sound = false;
  }
  console.log(sound ? '\nThe dry run is sound: every good performance passed and every bad one failed. No model was used.' : `\nThe dry run is NOT sound with ${model}. Do not start a live pilot.`);
  return sound;
}

async function askForKey(model) {
  const key = await readKey(), others = await checkKey(key, model, PROVIDER);
  console.log(`The key works and may use ${model}. ${others.length ? `It lists ${others.length} other models as well. The pilot refuses them, but check the restriction of the project.` : 'It lists no other model.'}`);
  return key;
}

/**
 * The only function that can spend money, so it checks the approval itself.
 * It asks for the key only after a sound dry run, and the approval is used up
 * only when the first request to the model is about to be sent.
 * `script`, `results` and `askKey` are for a rehearsal of this function.
 */
export async function live({ model, repetitions, confirm }, { script = () => undefined, results = RESULTS, askKey = askForKey } = {}) {
  checkLive({ confirm, platform: process.platform, model, repetitions, env: process.env });
  if (await fs.access(resultsFile(results)).then(() => true, () => false)) throw used(results);
  if (!await rehearse(model)) return 1;
  const key = await askKey(model);
  const total = { requests: 0, input: 0, output: 0 }, runs = [], tool = await run(['codex', '--version'], { env: isolatedEnv(os.tmpdir()) });
  const about = { skillbridge: VERSION, agent: tool.stdout.trim(), model, repetitions, started: new Date().toISOString(), limits: LIMITS };
  const state = () => ({ ...about, planned: plan(repetitions).length, total, runs });
  let claim = null, claimed = null;
  // Every request waits for it, and only the first one does it.
  const approve = async () => { claimed = await (claim ??= claimResults(results, state())); };
  console.log('\nLive:');
  try {
    for (const entry of plan(repetitions)) {
      const result = await perform(entry, { model, key, total, script: script(entry), approve });
      if (claim) await claim; // Another pilot can have been faster.
      runs.push(result);
      await claimed?.save(state());
      show(result);
    }
  } finally {
    // Claimed, but stopped before the first request was sent, also by an error: nothing was used up.
    if (claimed && !total.requests) { await claimed.release(); console.log('\nNothing was sent to a model, so the approval can still be used.'); }
  }
  for (const { id } of SCENARIOS) {
    for (let repetition = 1; repetition <= repetitions; repetition++) console.log(`${id}, ${repetition}: ${compare(Object.fromEntries(runs.filter(r => r.scenario === id && r.repetition === repetition).map(r => [r.arm, r.passed])))}`);
  }
  console.log(`\nTotal: ${total.requests} requests, ${total.input} input and ${total.output} output tokens. Read the answers in ${path.relative(ROOT, resultsFile(results))} before you believe a result.`);
  return runs.some(r => r.passed === null) ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(await fs.realpath(process.argv[1])).href) {
  const { values } = parseArgs({ options: { live: { type: 'boolean' }, confirm: { type: 'string' }, model: { type: 'string' }, repeat: { type: 'string', default: '1' } } });
  const repetitions = Number(values.repeat);
  try {
    process.exitCode = values.live ? await live({ model: values.model, repetitions, confirm: values.confirm }) : await rehearse(values.model ?? 'gpt-6.1-terra') ? 0 : 1;
  } catch (error) {
    // Our own messages explain themselves. Anything else is a defect, and needs its origin.
    console.error(error.constructor === Error ? `\n${error.message}` : error);
    process.exitCode = 1;
  }
}
