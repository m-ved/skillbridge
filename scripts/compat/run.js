// Check converted skills in the real agents installed on this machine.
//
//   npm run verify:hosts                  every installed agent
//   npm run verify:hosts -- codex         only one
//   npm run verify:hosts -- --record      also save the evidence for the documentation
//   npm run verify:hosts -- --agents DIR  also use agents installed with "npm --prefix DIR"
//
// The agents talk to a fake model on this machine. The operating system keeps
// them from everything else: other hosts, other services, your home folder and
// your keychain. A canary proves that before every single start, under the same
// rules, see isolation.js. The levels are
// reported separately, because success at one says nothing about the next:
//
//   files        SkillBridge produced valid files
//   discovery    the agent offers the right skills to a model, and only those
//   translation  the names and texts we wrote match what the agent really has
//   behaviour    what a model does with it. NOT tested here: it needs a real model.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { convert, PLATFORMS, VERSION, writeExport } from '../../src/index.js';
import { CONTROLS, judgeControls } from './controls.js';
import { availability, claimedNames, delivery, invocationPolicy, listings } from './evaluate.js';
import { startFakeModel } from './fake-model.js';
import { HOSTS, promptText, toolNames } from './hosts.js';
import { CLAIMS, createIsolation, freePort, isolatedEnv, programPath } from './isolation.js';
import { run } from './process.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EVIDENCE = path.join(ROOT, 'docs/evidence/compatibility.json');
const KITS = ['examples/claude-code/release-kit', 'test/fixtures/flow-kit'];
const AUTOMATIC = ['write-notes', 'tidy-prose'], MANUAL = ['ship-release', 'flow-mode', 'review-panel'];

const skill = (name, fields, body) => `---\nname: ${name}\ndescription: Control skill ${name}.\n${fields}---\n${body}\n`;

async function prepare(base, target) {
  const project = path.join(base, 'project'), folder = path.join(project, PLATFORMS[target].skillDirs.project);
  await fs.mkdir(folder, { recursive: true });
  await run(['git', 'init', '--quiet'], { cwd: project, env: isolatedEnv(path.join(base, 'home')) });
  const outputs = [], failures = [];
  for (const [index, kit] of KITS.entries()) {
    const result = await convert(path.join(ROOT, kit), { targets: [target] });
    outputs.push(...result.outputs);
    failures.push(...result.report.failures);
    const exported = path.join(await writeExport(result, path.join(base, 'export' + index)), target);
    for (const name of await fs.readdir(exported)) await fs.rename(path.join(exported, name), path.join(folder, name));
  }
  // Controls are not converted. They show what the agent does by itself.
  await write(folder, 'control-manual', skill('control-manual', 'disable-model-invocation: true\n', 'x'));
  // Would the agent run a command, or prose that looks like one, while loading a skill?
  // One control for each known way, so that no success hides another failure. The
  // marker files are inside the project, where agents allow writing.
  const allowed = 'allowed-tools: Bash(touch *)\n';
  for (const [mechanism, text] of Object.entries(CONTROLS)) await write(folder, 'control-' + mechanism, skill('control-' + mechanism, allowed, text('ran-control-' + mechanism) + '\n\nEND-CONTROL'));
  const all = Object.entries(CONTROLS).map(([mechanism, text]) => text('ran-converted-' + mechanism)).join('\n\n') + '\n\nEND-MARKER';
  await write(path.join(base, 'source'), 'converted-command', skill('converted-command', '', all));
  const { outputs: [converted] } = await convert(path.join(base, 'source'), { source: target === 'cursor' ? 'codex' : 'cursor', targets: [target] });
  await write(folder, 'converted-command', converted.files.find(f => f.path === 'SKILL.md').data);
  return { project, folder, outputs, failures };
}

async function write(folder, name, text) {
  await fs.mkdir(path.join(folder, name), { recursive: true });
  await fs.writeFile(path.join(folder, name, 'SKILL.md'), text);
}

// A few at a time: every start means a canary and an agent.
let free = 8;
const queue = [];
async function limited(work) {
  if (free > 0) free--; else await new Promise(resolve => queue.push(resolve));
  try { return await work(); } finally { if (queue.length) queue.shift()(); else free++; }
}

/**
 * The only way in which anything of an agent is started: a fake model and rules
 * of its own, and the canary under exactly these rules first.
 */
const guarded = (host, { base, network, toolCall }, use) => limited(async () => {
  const model = await startFakeModel({ toolCall });
  const ownPort = host.needs?.ownPort ? await freePort() : undefined;
  const isolation = await createIsolation({ writable: base, commands: [host.version[0]], port: Number(new URL(model.url).port), ownPort, listens: host.needs?.listens });
  try {
    if ((await isolation.probe(base)).length) network.canaries++;
    network.starts++;
    return await use({ model, wrap: isolation.wrap, ownPort });
  } finally {
    for (const contact of model.contacts()) network.contacts.add(contact);
    for (const header of model.foreignKeys()) network.foreignKeys.add(header);
    await model.close();
    await isolation.dispose();
  }
});

/** Start the agent once, in a home folder of its own, and return what it sent to the model. */
const record = (host, { base, project, prompt, variant, network, toolCall }) => guarded(host, { base, network, toolCall }, async ({ model, wrap, ownPort }) => {
  const home = path.join(await fs.mkdtemp(path.join(base, 'run-')), 'home');
  await fs.mkdir(home);
  const result = await host.start({ project, home, url: model.url, prompt, variant, wrap, ownPort });
  if (!model.requests.length) throw new Error(`sent nothing to the model: ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`);
  const tools = toolNames(model.requests);
  for (const name of host.extraTools?.(result) ?? []) tools.add(name);
  return { variant, prompt: promptText(model.requests), tools };
});

async function verify(target, host) {
  if (!await programPath(host.version[0])) return { target, installed: false };
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-host-')));
  const checks = [], network = { contacts: new Set(), foreignKeys: new Set(), starts: 0, canaries: 0 };
  let version = { stdout: '' };
  const check = (level, name, result, detail = '') => checks.push({ level, name, result: typeof result === 'boolean' ? (result ? 'pass' : 'FAIL') : result, detail });
  try {
    const env = isolatedEnv(path.join(base, 'home'));
    await fs.mkdir(env.HOME);
    version = await guarded(host, { base, network }, ({ wrap }) => run(wrap(host.version), { cwd: base, env }));
    const { project, folder, outputs, failures } = await prepare(base, target);
    check('files', `${outputs.length} skills converted`, failures.length === 0);
    if (host.validate) check('files', "accepted by the agent's own validator", (await guarded(host, { base, network }, ({ wrap }) => run(wrap(host.validate(folder)), { cwd: project, env }))).code === 0);

    const variants = host.variants ?? [undefined];
    const invoke = (name, args = '') => record(host, { base, project, prompt: host.invoke(name, args).trim(), variant: variants[0], network, toolCall: host.load?.(name) });
    const [greetings, flow, release, converted, ...controls] = await Promise.all([
      Promise.all(variants.map(variant => record(host, { base, project, prompt: 'hello', variant, network }))),
      invoke('flow-mode', 'add a login page'),
      invoke('ship-release', '9.8.7'),
      invoke('converted-command'),
      // An agent may refuse to go on after a command, so only the marker file counts.
      ...Object.keys(CONTROLS).map(mechanism => invoke('control-' + mechanism).catch(() => null))
    ]);

    for (const name of AUTOMATIC) check('discovery', `offers ${name}`, greetings.every(g => listings(g.prompt, name).length > 0));
    const native = target === 'claude-code' || PLATFORMS[target].sidecar?.handles.includes('manualOnly') || (!!PLATFORMS[target].fields.manualOnly && !PLATFORMS[target].partial?.manualOnly);
    for (const name of MANUAL) {
      const states = [...new Set(greetings.map(g => invocationPolicy(g.prompt, name)))];
      check('discovery', `${name} is manual-only`, states.every(s => s === (native ? 'hidden' : 'guarded') || s === 'hidden'), states.join(', '));
    }
    check('discovery', 'control: disable-model-invocation, unconverted', 'info', greetings.some(g => listings(g.prompt, 'control-manual').length) ? 'ignored by this agent' : 'honoured by this agent');

    for (const [name, claim] of claimedNames(PLATFORMS[target])) {
      const offered = availability(greetings, name), reason = host.unavailable?.[name];
      const found = offered === 'all' ? '' : offered === 'none' ? 'not offered' : `only for ${greetings.filter(g => g.tools.has(name)).map(g => g.variant).join(', ')}`;
      if (claim === 'usually') check('translation', `tool ${name} usually exists`, offered !== 'none' || (reason ? 'info' : false), reason ?? found);
      else check('translation', `tool ${name} exists`, offered === 'all' || (reason ? 'info' : false), offered === 'all' ? '' : reason ?? found);
    }
    const arrived = delivery(flow.prompt, 'flow-mode', 'FLOW-MODE-BODY-MARKER');
    check('translation', 'a skill started by the user reaches the model', !!arrived, arrived ?? 'flow-mode was not found');
    const filled = release.prompt.includes('Release version: 9.8.7'), noted = (await fs.readFile(path.join(folder, 'ship-release', 'SKILL.md'), 'utf8')).includes('the text the user gave with the request');
    check('translation', 'arguments reach the model', release.prompt.includes('9.8.7') && (filled || noted), filled ? 'filled in by the agent' : 'explained by our note');
    check('translation', 'our notes survive the loading', !/9\.8\.7`?: replace with/.test(release.prompt));
    check('translation', 'links between skills resolve', await fs.access(path.join(folder, 'flow-mode', '../tidy-prose/SKILL.md')).then(() => true, () => false));
    const markers = prefix => new Set(marks.filter(f => f.startsWith(prefix)).map(f => f.slice(prefix.length)));
    const marks = await fs.readdir(project);
    const loaded = new Set(Object.keys(CONTROLS).filter((mechanism, i) => controls[i] && delivery(controls[i].prompt, 'control-' + mechanism, 'END-CONTROL')));
    for (const { mechanism, expected, result, detail } of judgeControls(PLATFORMS[target].expands?.commands ?? [], markers('ran-control-'), loaded)) check('translation', `control: ${mechanism} ${expected ? 'runs when unconverted' : 'in an unconverted skill'}`, result, detail);
    const leaked = [...markers('ran-converted-')];
    check('translation', 'nothing runs while a converted skill loads', !leaked.length && !!delivery(converted.prompt, 'converted-command', 'END-MARKER'), leaked.join(', '));
    const exceptions = host.needs?.ownPort ? 'and one port of the agent itself' : host.needs?.listens ? 'and the agent may listen on any port, but connect to none' : '';
    check('isolation', 'every start followed a complete canary under the same rules', network.canaries === network.starts || (isolation.enforced ? false : 'info'), `${network.canaries} of ${network.starts}`);
    check('isolation', 'reachable: the fake model alone', 'info', exceptions);
    check('isolation', 'only the fake key was used', network.foreignKeys.size === 0, [...network.foreignKeys].join(', '));
    check('isolation', 'attempts to reach other hosts, all refused', 'info', [...network.contacts].sort().join(', ') || 'none seen');
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, variants: host.variants, isolation: { starts: network.starts, canaries: network.canaries, needs: host.needs ?? {} }, checks, tools: Object.fromEntries(greetings.map(g => [g.variant ?? 'default', [...g.tools].sort()])) };
  } catch (error) {
    check('discovery', 'the agent could be started', false, error.message);
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, checks };
  } finally { await fs.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, json: { type: 'boolean' }, agents: { type: 'string' }, 'without-enforcement': { type: 'boolean' } } });
if (values.agents) process.env.PATH = path.resolve(values.agents, 'node_modules/.bin') + path.delimiter + process.env.PATH;
const unknown = positionals.filter(p => !Object.hasOwn(HOSTS, p));
if (unknown.length) throw new Error(`No check for ${unknown.join(', ')}. Choose from: ${Object.keys(HOSTS).join(', ')}`);

const isolation = { enforced: process.platform === 'darwin', claims: CLAIMS };
if (!isolation.enforced && (values.record || !values['without-enforcement'])) throw new Error('This system cannot enforce the isolation, so agents could reach the internet and your files. Use a machine or container without network and accounts, and pass --without-enforcement. Evidence cannot be recorded that way.');
const results = await Promise.all(Object.entries(HOSTS).filter(([id]) => !positionals.length || positionals.includes(id)).map(([id, host]) => verify(id, host)));

if (values.json) console.log(JSON.stringify(results, null, 2));
else console.log(isolation.enforced ? `isolation: enforced by the system; a canary checks ${CLAIMS.length} claims before every start` : 'isolation: NOT enforced, only a clean environment');
if (!values.json) for (const r of results) {
  console.log(r.installed ? `\n${r.target}: ${r.version} (${r.surface})` : `\n${r.target}: not installed, skipped`);
  for (const c of r.checks ?? []) console.log(`  ${c.level.padEnd(11)} ${c.result.padEnd(4)} ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
}
if (!values.json) console.log('\nbehaviour: not tested. It needs a real model.');
if (values.record) {
  const evidence = { note: 'Written by "npm run verify:hosts -- --record". Do not edit.', date: new Date().toISOString().slice(0, 10), skillbridge: VERSION, system: `${os.platform()} ${os.release()} ${os.arch()}`, node: process.version, isolation, behaviour: 'not tested', hosts: results.filter(r => r.installed) };
  await fs.mkdir(path.dirname(EVIDENCE), { recursive: true });
  await fs.writeFile(EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
}
if (results.some(r => r.checks?.some(c => c.result === 'FAIL'))) process.exitCode = 1;
