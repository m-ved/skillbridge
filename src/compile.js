// The public operations: inspect, convert, validate, and writing an export to disk.
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { redact, unsafePath } from './analysis/security.js';
import { emit } from './emit.js';
import { checkMetadata, isValidName, parseSkill } from './format.js';
import { discover, loadSkills } from './ir.js';
import { isWithin, resolveInside } from './paths.js';
import { TARGETS } from './platforms/index.js';
import { openSource } from './sources/index.js';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const NOTE = 'Static analysis only. "ready" means that no known problem was found, not that the skill was run in the target.';

/** Analyse a source and report how each skill would fare on every target. Writes nothing. */
export async function inspect(input, options = {}) {
  const { report } = await convert(input, { targets: TARGETS, ...options, allowDuplicates: true });
  return report;
}

/**
 * Convert every skill of a source in memory.
 *
 * @param {string} input local path, owner/repo[/path][@ref] or GitHub URL
 * @param {{ source?: string, targets?: readonly string[], skills?: string[], allowDuplicates?: boolean, git?: object }} options
 * @returns {Promise<{ report: object, outputs: ReturnType<typeof emit>[] }>}
 */
export async function convert(input, { source = 'auto', targets = ['universal'], skills: wanted, allowDuplicates = false, git } = {}) {
  const chosen = [...new Set(targets)];
  const unknown = chosen.filter(t => !TARGETS.includes(t));
  if (!chosen.length || unknown.length) throw new Error(`Unknown target: ${unknown.join(', ') || '(none)'}. Choose from: ${TARGETS.join(', ')}`);

  const tree = await openSource(input, git);
  try {
    let { skills, failures } = await loadSkills(tree, { source });
    if (wanted?.length) {
      const absent = wanted.filter(w => !skills.some(s => s.name === w));
      if (absent.length) throw new Error(`No convertible skill named ${absent.join(', ')} in the source`);
      skills = skills.filter(s => wanted.includes(s.name));
      failures = [];
    }
    if (!allowDuplicates) rejectDuplicates(skills);

    const included = new Set(skills.map(s => s.name));
    const outputs = [], described = [];
    for (const skill of skills) {
      try {
        const results = chosen.map(target => emit(skill, target, { included }));
        described.push(redact(describe(skill, results)));
        outputs.push(...results);
      } catch (error) { failures.push({ path: path.posix.join(skill.dir, 'SKILL.md'), error: error.message }); }
    }
    const statuses = described.flatMap(s => s.outputs.map(o => o.status));
    return {
      outputs,
      report: {
        schemaVersion: 2,
        compiler: { name: 'skillbridge', version: VERSION },
        source: tree.provenance,
        targets: chosen,
        summary: { skills: described.length, ready: statuses.filter(s => s === 'ready').length, review: statuses.filter(s => s === 'review').length, failed: failures.length },
        skills: described,
        failures,
        note: NOTE
      }
    };
  } finally { await tree.close(); }
}

function describe(skill, results) {
  const warned = list => list.some(d => d.severity === 'warning');
  return {
    name: skill.name,
    path: skill.dir || '.',
    detected: { platform: skill.source.platform, evidence: skill.source.evidence },
    license: { id: skill.license.id, source: skill.license.source, restricted: skill.license.restricted },
    requires: [...new Set(skill.tools.map(t => t.capability))].sort(),
    dependsOn: [...new Set(skill.dependencies.map(d => d.name))].sort(),
    frontmatter: skill.attributes,
    diagnostics: skill.diagnostics,
    sourceFiles: skill.files.map(({ path, sha256, bytes, executable }) => ({ path, sha256, bytes, executable })),
    outputs: results.map(r => ({
      target: r.target,
      status: warned(skill.diagnostics) || warned(r.diagnostics) ? 'review' : 'ready',
      diagnostics: r.diagnostics,
      changes: r.changes,
      files: r.files.map(({ path, sha256, origin }) => ({ path, sha256, origin }))
    }))
  };
}

function rejectDuplicates(skills) {
  const byName = new Map();
  for (const skill of skills) byName.set(skill.name, [...(byName.get(skill.name) ?? []), skill.dir || '.']);
  const clashes = [...byName].filter(([, dirs]) => dirs.length > 1);
  if (!clashes.length) return;
  const shown = clashes.slice(0, 5).map(([name, dirs]) => `  ${name}: ${dirs.slice(0, 4).join(', ')}${dirs.length > 4 ? `, and ${dirs.length - 4} more` : ''}`);
  throw new Error(`${clashes.length} skill name(s) occur more than once. Point at one folder, such as <source>/skills.\n${shown.join('\n')}`);
}

/** Check skills against the Agent Skills specification, without any conversion. */
export async function validate(input, { git } = {}) {
  const tree = await openSource(input, git);
  try {
    const dirs = discover(tree);
    if (!dirs.length) throw new Error('No SKILL.md found in the source');
    const results = [];
    for (const dir of dirs) {
      const folderName = path.posix.basename(dir) || path.basename(tree.hostPath) || undefined;
      const file = (dir ? dir + '/' : '') + 'SKILL.md';
      let problems;
      try { problems = checkMetadata(parseSkill((await tree.read(file)).toString('utf8')).attributes, { folderName }); } catch (error) { problems = [error.message]; }
      results.push({ path: file, problems });
    }
    return results;
  } finally { await tree.close(); }
}

/**
 * Turn outputs into a list of places to write. This is where trust begins:
 * the caller may not have used convert(), so nothing about the values is known.
 * Each value is read once, so that it cannot differ when it is used.
 */
function planWrites(outputs) {
  const refuse = (what, value, why) => { throw new Error(`Cannot write the export: ${what} ${JSON.stringify(value) ?? String(value)} ${why}`); };
  const plan = [];
  for (const { target, name, files } of outputs) {
    if (typeof target !== 'string' || !TARGETS.includes(target)) refuse('target', target, 'is not a supported target');
    if (!isValidName(name)) refuse('name', name, 'is not a valid skill name');
    if (unsafePath(name)) refuse('name', name, unsafePath(name));
    for (const { path: file, data, executable } of files) {
      if (typeof file !== 'string') refuse('path', file, 'is not text');
      if (unsafePath(file)) refuse('path', file, unsafePath(file));
      plan.push({ parts: [target, name, ...file.split('/')], data, mode: executable ? 0o755 : 0o644 });
    }
  }
  return plan;
}

/**
 * Write an export to a new folder: <output>/<target>/<skill>/...
 *
 * Everything is staged next to the destination first, so a failure part-way
 * leaves nothing behind. An existing folder is never touched, and nothing is
 * written outside the output, whatever `outputs` contains.
 */
export async function writeExport({ report, outputs }, output, { sourcePath } = {}) {
  const plan = planWrites(outputs);
  const requested = path.resolve(output);
  const parent = await fs.realpath(path.dirname(requested)).catch(() => { throw new Error('The folder that should contain the output does not exist: ' + path.dirname(requested)); });
  const destination = path.join(parent, path.basename(requested));
  if (sourcePath) {
    const real = await fs.realpath(sourcePath).catch(() => null);
    const source = real && (await fs.stat(real)).isDirectory() ? real : real && path.dirname(real);
    if (source && (isWithin(destination, source) || isWithin(source, destination))) throw new Error('Output must not overlap the source: ' + output);
  }
  if (await fs.lstat(destination).then(() => true, () => false)) throw new Error('Output already exists: ' + output);

  const staging = await fs.mkdtemp(path.join(parent, '.skillbridge-'));
  try {
    for (const { parts, data, mode } of plan) {
      const place = resolveInside(staging, ...parts);
      await fs.mkdir(path.dirname(place), { recursive: true });
      // Only the executable bit is kept; setuid and similar modes never are.
      await fs.writeFile(place, data, { mode, flag: 'wx' });
    }
    await fs.writeFile(path.join(staging, 'conversion-report.json'), JSON.stringify(report, null, 2) + '\n');
    await fs.chmod(staging, 0o755);
    // mkdir fails if something appeared here meanwhile, which rename would not do for an empty folder.
    await fs.mkdir(destination);
    try {
      for (const entry of await fs.readdir(staging)) await fs.rename(path.join(staging, entry), path.join(destination, entry));
    } catch (error) { throw new Error(`Output may be incomplete at ${destination}: ${error.message}`); }
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
  return destination;
}
