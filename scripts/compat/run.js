// Check converted skills in the real agents installed on this machine.
//
//   npm run verify:hosts                  every installed agent
//   npm run verify:hosts -- codex         only one
//   npm run verify:hosts -- --record      also save the evidence for the documentation
//
// The agents talk to a fake model on this machine. There are no model calls, no
// costs, no accounts, and no access to your own configuration. The levels are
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
import { availability, claimedNames, delivery, invocationPolicy, listing } from './evaluate.js';
import { startFakeModel } from './fake-model.js';
import { HOSTS, promptText, toolNames } from './hosts.js';
import { run } from './process.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EVIDENCE = path.join(ROOT, 'docs/evidence/compatibility.json');
const KITS = ['examples/claude-code/release-kit', 'test/fixtures/flow-kit'];
const AUTOMATIC = ['write-notes', 'tidy-prose'], MANUAL = ['ship-release', 'flow-mode', 'review-panel'];

const skill = (name, fields, body) => `---\nname: ${name}\ndescription: Control skill ${name}.\n${fields}---\n${body}\n`;

async function prepare(base, target) {
  const project = path.join(base, 'project'), folder = path.join(project, PLATFORMS[target].skillDirs.project);
  await fs.mkdir(folder, { recursive: true });
  await run(['git', 'init', '--quiet'], { cwd: project });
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
  const text = file => `Now: !\`touch ${file}\` and prefer \`a!\` touch ${file}-prose; \`b\`.\n\nEND-MARKER`;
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
async function record(host, { base, project, prompt, variant }) {
  const home = path.join(await fs.mkdtemp(path.join(base, 'run-')), 'home');
  await fs.mkdir(home);
  const model = await startFakeModel();
  try {
    const result = await host.start({ project, home, url: model.url, prompt, variant });
    if (!model.requests.length) throw new Error(`sent nothing to the model: ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`);
    const tools = toolNames(model.requests);
    for (const name of host.extraTools?.(result) ?? []) tools.add(name);
    return { variant, prompt: promptText(model.requests), tools };
  } finally { await model.close(); }
}

async function verify(target, host) {
  const version = await run(host.version);
  if (version.missing) return { target, installed: false };
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-host-')));
  const checks = [];
  const check = (level, name, result, detail = '') => checks.push({ level, name, result: typeof result === 'boolean' ? (result ? 'pass' : 'FAIL') : result, detail });
  try {
    const { project, folder, outputs, failures } = await prepare(base, target);
    check('files', `${outputs.length} skills converted`, failures.length === 0);
    if (host.validate) check('files', "accepted by the agent's own validator", (await run(host.validate(folder), { cwd: project, env: { ...process.env, HOME: base, CLAUDE_CONFIG_DIR: base } })).code === 0);

    const variants = host.variants ?? [undefined];
    const invoke = (name, args = '') => record(host, { base, project, prompt: host.invoke(name, args).trim(), variant: variants[0] });
    const [greetings, flow, release, converted] = await Promise.all([
      Promise.all(variants.map(variant => record(host, { base, project, prompt: 'hello', variant }))),
      invoke('flow-mode', 'add a login page'),
      invoke('ship-release', '9.8.7'),
      invoke('converted-command'),
      invoke('control-command').catch(() => null)
    ]);

    for (const name of AUTOMATIC) check('discovery', `offers ${name}`, greetings.every(g => listing(g.prompt, name)));
    const native = target === 'claude-code' || PLATFORMS[target].sidecar?.handles.includes('manualOnly') || (!!PLATFORMS[target].fields.manualOnly && !PLATFORMS[target].partial?.manualOnly);
    for (const name of MANUAL) {
      const states = [...new Set(greetings.map(g => invocationPolicy(g.prompt, name)))];
      check('discovery', `${name} is manual-only`, states.every(s => s === (native ? 'hidden' : 'guarded') || s === 'hidden'), states.join(', '));
    }
    check('discovery', 'control: disable-model-invocation, unconverted', 'info', greetings.some(g => listing(g.prompt, 'control-manual')) ? 'ignored by this agent' : 'honoured by this agent');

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
    const by = prefix => ran.filter(f => f.startsWith(prefix)).map(f => (f.endsWith('-prose') ? 'prose' : 'the command')).sort().join(' and ');
    check('translation', 'control: commands in an unconverted skill', 'info', by('ran-control') ? `the agent ran ${by('ran-control')}` : 'nothing was run');
    check('translation', 'nothing runs while a converted skill loads', !by('ran-converted') && !!delivery(converted.prompt, 'converted-command', 'END-MARKER'), by('ran-converted'));
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, variants: host.variants, checks, tools: Object.fromEntries(greetings.map(g => [g.variant ?? 'default', [...g.tools].sort()])) };
  } catch (error) {
    check('discovery', 'the agent could be started', false, error.message);
    return { target, installed: true, version: version.stdout.trim().split('\n')[0], surface: host.surface, checks };
  } finally { await fs.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { record: { type: 'boolean' }, json: { type: 'boolean' } } });
const unknown = positionals.filter(p => !Object.hasOwn(HOSTS, p));
if (unknown.length) throw new Error(`No check for ${unknown.join(', ')}. Choose from: ${Object.keys(HOSTS).join(', ')}`);
const results = await Promise.all(Object.entries(HOSTS).filter(([id]) => !positionals.length || positionals.includes(id)).map(([id, host]) => verify(id, host)));

if (values.json) console.log(JSON.stringify(results, null, 2));
else for (const r of results) {
  console.log(r.installed ? `\n${r.target}: ${r.version} (${r.surface})` : `\n${r.target}: not installed, skipped`);
  for (const c of r.checks ?? []) console.log(`  ${c.level.padEnd(11)} ${c.result.padEnd(4)} ${c.name}${c.detail ? `: ${c.detail}` : ''}`);
}
if (!values.json) console.log('\nbehaviour: not tested. It needs a real model.');
if (values.record) {
  const evidence = { note: 'Written by "npm run verify:hosts -- --record". Do not edit.', date: new Date().toISOString().slice(0, 10), skillbridge: VERSION, system: `${os.platform()} ${os.release()} ${os.arch()}`, node: process.version, behaviour: 'not tested', hosts: results.filter(r => r.installed) };
  await fs.mkdir(path.dirname(EVIDENCE), { recursive: true });
  await fs.writeFile(EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
}
if (results.some(r => r.checks?.some(c => c.result === 'FAIL'))) process.exitCode = 1;
