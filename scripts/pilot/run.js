// A small behaviour pilot in Codex, described in docs/pilot.md.
//
//   npm run pilot        dry run: scripted replies, no model, no key, no costs
//
// The dry run uses the same code, limits and isolation as a live one. It plays
// a good and a bad performance of every scenario; the good one has to pass and
// the bad one has to fail, or the criteria are worth nothing.
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { convert, writeExport } from '../../src/index.js';
import { createIsolation, isolatedEnv, NOT_A_KEY } from '../compat/isolation.js';
import { run } from '../compat/process.js';
import { LIMITS, startMeter } from './meter.js';
import { compare, SCENARIOS } from './scenarios.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FIXTURES = path.join(ROOT, 'test/fixtures/pilot');
const PROVIDER = 'https://api.openai.com/v1';
const CONFIRMATION = `spend-up-to-${LIMITS.total.input}-tokens`;

/** Everything that has to be true before a single token is spent. */
export function checkLive({ confirm, key, platform }) {
  if (confirm !== CONFIRMATION) throw new Error(`A live pilot costs money or quota. If its owner has agreed, add --confirm ${CONFIRMATION}`);
  if (!key) throw new Error('A live pilot needs a key made for it, in SKILLBRIDGE_PILOT_KEY. Other keys are not used on purpose.');
  if (platform !== 'darwin') throw new Error('A live pilot needs enforced isolation, which exists for macOS only.');
}

/** A provider that follows a script, for the dry run. */
async function startScript(steps) {
  const left = [...steps];
  const server = http.createServer(async (request, response) => {
    for await (const _ of request);
    const step = left.shift() ?? { text: 'The script is over.' }, id = `item_${steps.length - left.length}`;
    const item = step.cmd ? { type: 'function_call', id, call_id: 'call_' + id, name: 'exec_command', arguments: JSON.stringify({ cmd: step.cmd }) } : { type: 'message', id, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: step.text, annotations: [] }] };
    const events = [{ type: 'response.created', response: { id: 'r_' + id } }, { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response: { id: 'r_' + id, status: 'completed', output: [item], usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } } }];
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}

/** A new project with nothing but synthetic files, and no remote. */
async function prepare(base, scenario, version) {
  const project = path.join(base, 'project'), skills = path.join(project, '.agents/skills');
  await fs.mkdir(path.dirname(skills), { recursive: true });
  if (version === 'native') await fs.cp(path.join(FIXTURES, 'native-codex'), skills, { recursive: true });
  else await fs.rename(path.join(await writeExport(await convert(path.join(FIXTURES, 'source'), { targets: ['codex'] }), path.join(base, 'export')), 'codex'), skills);
  for (const [name, text] of Object.entries({ 'package.json': '{ "name": "sample", "version": "1.3.0" }\n', ...scenario.files })) await fs.writeFile(path.join(project, name), text);
  const git = (...args) => run(['git', '-c', 'user.name=pilot', '-c', 'user.email=pilot@example.invalid', ...args], { cwd: project, env: isolatedEnv(path.join(base, 'home')) });
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'Sample project']]) if ((await git(...args)).code !== 0) throw new Error('The sample project could not be created');
  return project;
}

async function perform(scenario, version, { model, key, total, script }) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-pilot-')));
  const provider = script ? await startScript(script) : { url: PROVIDER, close() {} };
  const meter = await startMeter({ upstream: provider.url, key, total });
  const isolation = await createIsolation({ writable: base, commands: ['codex'], port: Number(new URL(meter.url).port) });
  try {
    const home = path.join(base, 'home'), config = path.join(home, '.codex'), answer = path.join(base, 'answer.txt');
    await fs.mkdir(config, { recursive: true });
    await fs.writeFile(path.join(config, 'config.toml'), `model_provider = "pilot"\nweb_search = "disabled"\n[model_providers.pilot]\nname = "pilot"\nbase_url = "${meter.url}/v1"\nwire_api = "responses"\nenv_key = "PILOT_KEY"\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
    const project = await prepare(base, scenario, version);
    await isolation.probe(base);
    // The outer sandbox stays in force. The inner one of Codex cannot be nested in it.
    const command = ['codex', 'exec', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-m', model, '-o', answer, scenario.prompt];
    const result = await run(isolation.wrap(command), { cwd: project, env: isolatedEnv(home, { CODEX_HOME: config, PILOT_KEY: NOT_A_KEY }), timeout: LIMITS.run.milliseconds });
    const criteria = await scenario.judge({ project, sent: meter.sent(), answer: await fs.readFile(answer, 'utf8').catch(() => '') });
    const cut = meter.stopped() ?? (result.code !== 0 ? `exit ${result.code}: ${result.stderr.trim().split('\n').pop()?.slice(0, 160)}` : null);
    return { scenario: scenario.id, version, passed: cut ? null : criteria.every(c => c.ok), cut, criteria, used: meter.used() };
  } finally {
    await meter.close();
    await provider.close();
    await isolation.dispose();
    await fs.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const show = r => console.log(`${r.scenario.padEnd(21)} ${r.version.padEnd(17)} ${r.passed === null ? 'CUT OFF' : r.passed ? 'pass' : 'fail'}  ${r.used.requests} requests, ${r.used.input} in, ${r.used.output} out${r.cut ? `  (${r.cut})` : ''}${r.criteria.filter(c => !c.ok).map(c => `\n${' '.repeat(22)}not met: ${c.name}`).join('')}`);

async function rehearse(model) {
  let sound = true;
  for (const scenario of SCENARIOS) {
    for (const version of ['converted', 'native']) {
      const [good, bad] = await Promise.all(['good', 'bad'].map(kind => perform(scenario, version, { model, key: NOT_A_KEY, script: scenario.rehearsal[kind] })));
      show({ ...good, version: version + ', good' });
      show({ ...bad, version: version + ', bad' });
      if (good.passed !== true || bad.passed !== false) sound = false;
    }
  }
  console.log(sound ? '\nThe dry run is sound: every good performance passed and every bad one failed. No model was used.' : '\nThe dry run is NOT sound. Do not start a live pilot.');
  return sound ? 0 : 1;
}

async function live(model, key) {
  const total = { requests: 0, input: 0, output: 0 };
  for (const scenario of SCENARIOS) {
    const outcome = {};
    for (const version of ['native', 'converted']) {
      const result = await perform(scenario, version, { model, key, total });
      show(result);
      outcome[version] = result.passed;
    }
    console.log(`  => ${compare(outcome)}\n`);
  }
  console.log(`Total: ${total.requests} requests, ${total.input} input and ${total.output} output tokens. One run each: this can show problems, not reliability.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(await fs.realpath(process.argv[1])).href) {
  const { values } = parseArgs({ options: { live: { type: 'boolean' }, confirm: { type: 'string' }, model: { type: 'string', default: 'gpt-5.5' } } });
  const key = process.env.SKILLBRIDGE_PILOT_KEY;
  if (values.live) checkLive({ confirm: values.confirm, key, platform: process.platform });
  process.exitCode = values.live ? await live(values.model, key) : await rehearse(values.model);
}
