// Check converted skills in the real agents installed on this machine.
//
//   npm run verify:hosts                  every installed agent
//   npm run verify:hosts -- codex         only one
//   npm run verify:hosts -- --record      also save the evidence for the documentation
//   npm run verify:hosts -- --agents DIR  also use agents installed with "npm --prefix DIR"
//
// The agents talk to a fake model on this machine. The operating system keeps
// them from everything else: other hosts, your home folder and your keychain.
// That is tested before the first agent starts, see isolation.js. The levels are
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
import { availability, claimedNames, delivery, invocationPolicy, listings } from './evaluate.js';
import { startFakeModel } from './fake-model.js';
import { HOSTS, promptText, toolNames } from './hosts.js';
import { createIsolation, isolatedEnv, probe, programFolder } from './isolation.js';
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
  // The marker files are inside the project, where agents allow writing.
  const text = file => `Now: !\`touch ${file}\` and prefer \`a!\` touch ${file}-prose; \`b\`.\n\n- item \`\`\`!\n  touch ${file}-block\n  \`\`\`\n\nEND-MARKER`;
  await write(folder, 'control-command', skill('control-command', 'allowed-tools: Bash(touch *)\n', text('ran-control')));
  await write(path.join(base, 'source'), 'converted-command', skill('converted-command', '', text('ran-converted')));
  const { outputs: [converted] } = await convert(path.join(base, 'source'), { source: target === 'cursor' ? 'codex' : 'cursor', targets: [target] });
  await write(folder, 'converted-command', converted.files.find(f => f.path === 'SKILL.md').data);
  return { project, folder, outputs, failures };
}

async function write(folder, name, text) {
  await fs.mkdir(path.join(folder, name), { recursive: true });
  await fs.writeFile(path.join(folder, name, 'SKILL.md'), text);
}

/** Start the agent once, in a home folder of its own, and return what it sent to the model. */
async function record(host, { base, project, prompt, variant, wrap, network, toolCall }) {
  const home = path.join(await fs.mkdtemp(path.join(base, 'run-')), 'home');
  await fs.mkdir(home);
  const model = await startFakeModel({ toolCall });
  try {
    const result = await host.start({ project, home, url: model.url, prompt, variant, wrap });
    if (!model.requests.length) throw new Error(`sent nothing to the model: ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`);
    const tools = toolNames(model.requests);
    for (const name of host.extraTools?.(result) ?? []) tools.add(name);
    return { variant, prompt: promptText(model.requests), tools };
  } finally {
    for (const contact of model.contacts()) network.contacts.add(contact);
    for (const header of model.foreignKeys()) network.foreignKeys.add(header);
    await model.close();
  }
}

async function verify(target, host) {
  if (!await programFolder(host.version[0])) return { target, installed: false };
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-host-')));
  const checks = [], network = { contacts: new Set(), foreignKeys: new Set() };
  let version = { stdout: '' };
  const check = (level, name, result, detail = '') => checks.push({ level, name, result: typeof result === 'boolean' ? (result ? 'pass' : 'FAIL') : result, detail });
  try {
    const { wrap } = await createIsolation(base, [host.version[0]]);
    const env = isolatedEnv(path.join(base, 'home'));
    await fs.mkdir(env.HOME);
    version = await run(wrap(host.version), { cwd: base, env });
    const { project, folder, outputs, failures } = await prepare(base, target);
    check('files', `${outputs.length} skills converted`, failures.length === 0);
    if (host.validate) check('files', "accepted by the agent's own validator", (await run(wrap(host.validate(folder)), { cwd: project, env })).code === 0);

    const variants = host.variants ?? [undefined];
    const invoke = (name, args = '') => record(host, { base, project, prompt: host.invoke(name, args).trim(), variant: variants[0], wrap, network, toolCall: host.load?.(name) });
    const [greetings, flow, release, converted] = await Promise.all([
      Promise.all(variants.map(variant => record(host, { base, project, prompt: 'hello', variant, wrap, network }))),
      invoke('flow-mode', 'add a login page'),
      invoke('ship-release', '9.8.7'),
      invoke('converted-command'),
      invoke('control-command').catch(() => null)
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
    const ran = (await fs.readdir(project)).filter(f => f.startsWith('ran-'));
    const by = prefix => ran.filter(f => f.startsWith(prefix)).map(f => (f.endsWith('-prose') ? 'prose' : f.endsWith('-block') ? 'the block' : 'the command')).sort().join(', ');
const known = PLATFORMS[target].expands?.commands ?? [];
    // Where commands are known to run, a control that runs nothing means that the test is broken.
    check('translation', 'control: commands in an unconverted skill', known.length ? !!by('ran-control') : by('ran-control') ? false : 'info', by('ran-control') ? `the agent ran ${by('ran-control')}${known.length ? '' : ', which its platform file does not say'}` : 'nothing was run');
    check('translation', 'nothing runs while a converted skill loads', !by('ran-converted') && !!delivery(converted.prompt, 'converted-command', 'END-MARKER'), by('ran-converted'));
    check('isolation', 'only the fake key was used', network.foreignKeys.size === 0, [...network.foreignKeys].join(', '));
    check('isolation', 'attempts to reach other hosts, all refused', 'info', [...network.contacts].sort().join(', ') || 'none seen');
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, variants: host.variants, checks, tools: Object.fromEntries(greetings.map(g => [g.variant ?? 'default', [...g.tools].sort()])) };
  } catch (error) {
    check('discovery', 'the agent could be started', false, error.message);
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, checks };
  } finally { await fs.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, json: { type: 'boolean' }, agents: { type: 'string' }, 'without-enforcement': { type: 'boolean' } } });
if (values.agents) process.env.PATH = path.resolve(values.agents, 'node_modules/.bin') + path.delimiter + process.env.PATH;
const unknown = positionals.filter(p => !Object.hasOwn(HOSTS, p));
if (unknown.length) throw new Error(`No check for ${unknown.join(', ')}. Choose from: ${Object.keys(HOSTS).join(', ')}`);

/** Never start an agent on a promise: the isolation has to hold on this machine, now. */
async function requireIsolation() {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-probe-'))), model = await startFakeModel();
  try {
    const isolation = await createIsolation(base, []);
    if (!isolation.enforced) {
      if (values['without-enforcement']) return { enforced: false };
      throw new Error('This system cannot enforce the isolation, so agents could reach the internet and your files. Use a machine or container without network and accounts, and pass --without-enforcement.');
    }
    const claims = await probe(isolation, { port: new URL(model.url).port, cwd: base });
    const broken = Object.keys(claims).filter(claim => !claims[claim]);
    if (broken.length) throw new Error('The isolation does not hold. Not true: ' + broken.join('; '));
    return { enforced: true, tested: Object.keys(claims) };
  } finally { await model.close(); await fs.rm(base, { recursive: true, force: true }); }
}

const isolation = await requireIsolation();
const results = await Promise.all(Object.entries(HOSTS).filter(([id]) => !positionals.length || positionals.includes(id)).map(([id, host]) => verify(id, host)));

if (values.json) console.log(JSON.stringify(results, null, 2));
else console.log(isolation.enforced ? `isolation: enforced by the system and tested (${isolation.tested.length} claims)` : 'isolation: NOT enforced, only a clean environment');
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
