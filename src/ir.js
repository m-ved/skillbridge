// Source tree -> intermediate representation (IR).
//
// The IR describes what a skill needs without deciding what any target should
// do about it. Everything target-specific happens in emit.js.
import crypto from 'node:crypto';
import path from 'node:path';
import { parse } from 'yaml';
import { findHostText, findSubstitutions, findTools } from './analysis/constructs.js';
import { detectPlatform } from './analysis/detect.js';
import { isLicenseFile, resolveLicense } from './analysis/license.js';
import { findFileReferences, findSkillReferences } from './analysis/references.js';
import { isCredentialFile, scanText, unsafePath } from './analysis/security.js';
import { isPlainObject, isValidName, parseSkill, slugify } from './format.js';
import { PLATFORMS } from './platforms/index.js';

export const MAX_SKILL_BYTES = 50 * 1024 * 1024;
export const MAX_SKILL_FILES = 1000;
// Instructions of this size are useless to an agent, and analysing more invites abuse.
const MAX_SKILL_MD = 1024 * 1024;
const MAX_SCANNED_TEXT = 1024 * 1024;
const MAX_ARGUMENT_NAMES = 50;
const MANIFESTS = Object.values(PLATFORMS).map(p => p.signals.manifest).filter(Boolean);
// Exactly what emit.js writes. Anything else that uses the markers is the author's text.
const NOTES = /^\s*<!-- skillbridge:begin -->\n\*\*Compatibility notes\*\* \(converted[^\n]*\)\n\n([\s\S]*?)\n<!-- skillbridge:end -->\n*/;

/**
 * @typedef {{ code: string, severity: 'warning'|'info', message: string, locations?: string[] }} Diagnostic
 * @typedef {{
 *   modelInvocable: boolean, userInvocable: boolean, argumentHint?: string, argumentNames: string[],
 *   whenToUse?: string, paths: string[], allowedTools?: unknown, disallowedTools?: unknown,
 *   model?: unknown, effort?: unknown, context?: unknown, agent?: unknown, background?: unknown,
 *   hooks?: unknown, shell?: unknown, icon?: unknown, color?: unknown
 * }} Policy
 * @typedef {{
 *   name: string, dir: string, description: string, text: string, attributes: object, fullBody: string, body: string, bodyLine: number,
 *   metadata: { license?: string, compatibility?: string, metadata?: Record<string,string> },
 *   policy: Policy, extras: Record<string, unknown>,
 *   source: { platform: string | null, candidates: string[], evidence: string[] },
 *   tools: object[], substitutions: object[], hostText: object[],
 *   dependencies: { name: string, line: number, form: string }[], externalSkills: object[],
 *   files: { path: string, data: Buffer, bytes: number, sha256: string, executable: boolean }[],
 *   earlierNotes: string | null, license: object, inheritedLicense: Buffer | null, diagnostics: Diagnostic[]
 * }} Skill
 */

export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

/** Written into descriptions for targets without a manual-only setting, and read back as that setting. */
export const MANUAL_PREFIX = 'Manual use only: run this skill only when the user explicitly asks for it by name. ';

/** Combine repeated findings into one diagnostic that lists where they are. */
export function diagnostic(severity, code, message, locations) {
  const unique = [...new Set(locations ?? [])];
  return { code, severity, message, ...(unique.length ? { locations: unique } : {}) };
}

/** Skill folders in a source, outermost first, '' meaning the root itself. */
export function discover(tree) {
  const prefix = tree.root ? tree.root + '/' : '';
  const found = [...tree.entries.values()]
    .filter(e => e.type === 'file' && path.posix.basename(e.path) === 'SKILL.md' && e.path.startsWith(prefix))
    .map(e => path.posix.dirname(e.path).replace(/^\.$/, ''));
  const all = new Set(found);
  return found.filter(dir => {
    if (dir === tree.root) return true;
    for (let parent = path.posix.dirname(dir); ; parent = path.posix.dirname(parent)) {
      const folder = parent === '.' ? '' : parent;
      // A SKILL.md inside another skill is one of its resources. The exception is
      // a repository that keeps one skill at its root beside a collection.
      if (all.has(folder) && !(folder === tree.root && isCollectionPath(dir.slice(prefix.length)))) return false;
      if (folder === '' || folder === tree.root) return true;
    }
  }).sort();
}

function isCollectionPath(relative) { return !relative.includes('/') || /(?:^|\/)skills\//.test(relative); }

/** @returns {Promise<{ skills: Skill[], failures: { path: string, error: string }[] }>} */
export async function loadSkills(tree, { source = 'auto' } = {}) {
  if (source !== 'auto' && !Object.hasOwn(PLATFORMS, source)) throw new Error(`Unknown source platform: ${source}. Choose from: auto, ${Object.keys(PLATFORMS).join(', ')}`);
  const dirs = discover(tree);
  if (!dirs.length) throw new Error('No SKILL.md found in the source');
  const plugins = await pluginNames(tree);
  const skills = [], failures = [], names = new Map();

  const parsed = [];
  for (const dir of dirs) {
    const file = (dir ? dir + '/' : '') + 'SKILL.md';
    try {
      const tooLarge = bytes => { if (bytes > MAX_SKILL_MD) throw new Error(`SKILL.md is larger than ${MAX_SKILL_MD / 1024} KiB`); };
      tooLarge(tree.entries.get(file).bytes);
      const data = await tree.read(file);
      tooLarge(data.length);
      const text = decode(data, 'SKILL.md');
      if (text.includes('\0')) throw new Error('SKILL.md contains a NUL character');
      const skill = { dir, data, text, ...parseSkill(text) };
      const folder = path.posix.basename(dir) || path.basename(tree.hostPath) || tree.provenance.repository?.split('/')[1] || '';
      skill.folder = folder;
      skill.name = isValidName(skill.attributes.name) ? skill.attributes.name : slugify(skill.attributes.name ?? folder);
      if (!skill.name) throw new Error('Skill has no usable name');
      if (unsafePath(skill.name)) throw new Error(`Skill name "${skill.name}" ${unsafePath(skill.name)}`);
      names.set(dir, skill.name);
      parsed.push(skill);
    } catch (error) { failures.push({ path: file, error: error.message }); }
  }
  for (const item of parsed) {
    try { skills.push(await buildSkill(item, { tree, dirs, names, plugins, source })); } catch (error) { failures.push({ path: (item.dir ? item.dir + '/' : '') + 'SKILL.md', error: error.message }); }
  }
  return { skills, failures: failures.sort((a, b) => (a.path < b.path ? -1 : 1)) };
}

async function buildSkill(item, { tree, dirs, names, plugins, source }) {
  const { dir, text, attributes, literals, name, folder } = item;
  const diagnostics = [];
  const files = await collectFiles(tree, dir, dirs, diagnostics);
  const [previous, earlierNotes] = item.body.match(NOTES) ?? ['', null];
  const body = item.body.slice(previous.length);
  const bodyLine = item.bodyLine + previous.split('\n').length - 1;

  if (attributes.name === undefined) diagnostics.push(diagnostic('info', 'name-from-folder', `No name in the frontmatter; using the folder name "${name}".`));
  else if (attributes.name !== name) diagnostics.push(diagnostic('warning', 'name-normalized', `"${attributes.name}" is not a valid Agent Skills name; the export uses "${name}".`));
  if (folder !== name) diagnostics.push(diagnostic('info', 'folder-renamed', `Exported to folder "${name}"; the source folder is "${folder}".`));

  let description = typeof attributes.description === 'string' ? attributes.description.trim() : '';
  if (!description) {
    description = body.split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '';
    if (!description) throw new Error('Skill has neither a description nor any instructions');
    diagnostics.push(diagnostic('warning', 'description-derived', 'No description; using the first line of the instructions. Agents choose skills by description, so write a real one.'));
  }

  const { metadata, policy, extras } = readFrontmatter(attributes, literals, diagnostics);
  if (sidecarForbidsModel(files)) policy.modelInvocable = false;
  if (description.startsWith(MANUAL_PREFIX)) {
    policy.modelInvocable = false;
    description = description.slice(MANUAL_PREFIX.length);
  }
  const manifests = manifestsFor(tree, dir);
  const location = path.posix.join(tree.hostPath.replaceAll('\\', '/') || '.', dir);
  const detected = source === 'auto'
    ? detectPlatform({ location, manifests, attributes, body })
    : { platform: source, candidates: [source], evidence: ['selected with --source'] };
  if (!detected.platform) diagnostics.push(diagnostic('warning', 'mixed-platforms', `Uses constructs of several hosts (${detected.candidates.join(', ')}), so tool names were left as written. Pass --source to choose one.`));

  const platforms = detected.candidates;
  const tools = findTools(body, platforms, bodyLine).map(t => ({ ...t, file: 'SKILL.md' }));
  const substitutionOptions = { argumentNames: policy.argumentNames, takesArguments: policy.argumentHint !== undefined };
  // Few hosts define placeholders. In a skill that shows no sign of one of them,
  // "$1" and "!`x`" are ordinary text.
  const substitutes = platforms.some(id => id !== 'universal' && PLATFORMS[id].expands);
  const substitutions = substitutes ? findSubstitutions(body, { firstLine: bodyLine, ...substitutionOptions }).map(s => ({ ...s, file: 'SKILL.md' })) : [];
  const hostText = findHostText(body, bodyLine).map(h => ({ ...h, file: 'SKILL.md' }));
  for (const file of files) {
    const { content, binary, complete } = readableText(file);
    if (!complete) diagnostics.push(diagnostic('warning', 'partly-scanned', `Only the first ${MAX_SCANNED_TEXT / 1024} KiB were scanned.`, [file.path]));
    if (file.path !== 'SKILL.md' && /\.(?:md|mdc|markdown)$/i.test(file.path)) {
      for (const t of findTools(content, platforms)) tools.push({ ...t, file: file.path });
      // Hosts substitute placeholders in SKILL.md only, so in other files they were always literal text.
      for (const h of findHostText(content)) hostText.push({ ...h, file: file.path });
    }
    reportScan(scanText(content, { binary }), file.path, diagnostics);
  }
  const code = files.filter(f => f.executable || /^(?:scripts|hooks|bin)\//.test(f.path)).map(f => f.path);
  if (code.length) diagnostics.push(diagnostic('info', 'bundled-code', `Contains ${code.length} script file(s). SkillBridge copied them without running or auditing them.`, code.slice(0, 20)));

  const skillDirs = new Map([...names].filter(([d]) => d !== dir));
  const references = findFileReferences({ text: body, firstLine: bodyLine, dir, own: new Set(files.map(f => f.path)), tree: tree.entries, skillDirs });
  const at = item => `SKILL.md:${item.line}`;
  if (references.missing.length) diagnostics.push(diagnostic('warning', 'missing-file', `Refers to files that are not in the skill: ${list(references.missing.map(r => r.target))}.`, references.missing.map(at)));
  if (references.outside.length) diagnostics.push(diagnostic('warning', 'outside-file', `Refers to files outside the skill folder, which are not exported: ${list(references.outside.map(r => r.target))}.`, references.outside.map(at)));
  // Exported skills sit side by side, so only "../name/..." still leads to a sibling.
  const moved = references.skills.filter(r => !r.portable);
  if (moved.length) diagnostics.push(diagnostic('warning', 'moved-skill-link', `Links to other skills by a path that changes in the export: ${list(moved.map(r => r.target))}.`, moved.map(at)));
  const mentions = findSkillReferences(body, { self: name, names: [...new Set(names.values())], plugins, firstLine: bodyLine });
  if (mentions.unknown.length) diagnostics.push(diagnostic('warning', 'unknown-skill', `Refers to skills that are not in this source: ${list(mentions.unknown.map(u => u.text))}.`, mentions.unknown.map(at)));

  const { license, inheritedLicense } = await findLicense(tree, dir, files, metadata.license);
  if (!license.id) diagnostics.push(diagnostic('info', 'license-unknown', 'No license found. Without one, you may not have permission to redistribute this skill.'));
  else if (license.restricted) diagnostics.push(diagnostic('warning', 'license-restricted', `The license (${license.id}, from ${license.source}) may restrict modification or redistribution. Read it before sharing the output.`));

  return {
    name, dir, description, text, attributes, fullBody: item.body, body, bodyLine, metadata, policy, extras, source: detected, tools, substitutions, hostText,
    dependencies: [...references.skills, ...mentions.found].sort((a, b) => a.line - b.line), externalSkills: mentions.unknown,
    files, earlierNotes, license, inheritedLicense, diagnostics
  };
}

async function collectFiles(tree, dir, dirs, diagnostics) {
  const prefix = dir ? dir + '/' : '';
  // For a skill at the root of a collection, the other skills are not its resources.
  const nested = dirs.filter(d => d !== dir && d.startsWith(prefix)).map(d => d + '/');
  const mine = [...tree.entries.values()].filter(e => e.path.startsWith(prefix) && !nested.some(n => e.path.startsWith(n)));
  if (mine.length > MAX_SKILL_FILES) throw new Error(`Skill has ${mine.length} files; the limit is ${MAX_SKILL_FILES}`);
  if (mine.reduce((sum, e) => sum + e.bytes, 0) > MAX_SKILL_BYTES) throw new Error(`Skill is larger than ${MAX_SKILL_BYTES / 1024 / 1024} MiB`);

  const files = [], credentials = [], folded = new Map();
  let bytes = 0;
  for (const entry of mine) {
    const relative = entry.path.slice(prefix.length);
    if (entry.type === 'symlink') throw new Error('Symbolic links are not supported: ' + relative);
    if (entry.type !== 'file') throw new Error('Not a regular file: ' + relative);
    const reason = unsafePath(relative);
    if (reason) throw new Error(`Unsafe path ${JSON.stringify(relative)}: ${reason}`);
    // Folders count too: "Docs/a" beside "docs/b", or a file named like a folder.
    const parts = relative.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const place = parts.slice(0, depth).join('/') + (depth < parts.length ? '/' : ''), key = foldPath(place);
      if ((folded.get(key) ?? place) !== place) throw new Error(`"${place}" and "${folded.get(key)}" are the same path on macOS and Windows`);
      folded.set(key, place);
    }
    if (isCredentialFile(relative)) { credentials.push(relative); continue; }
    const data = await tree.read(entry.path);
    // Sizes were listed earlier and the file may have grown since.
    if ((bytes += data.length) > MAX_SKILL_BYTES) throw new Error(`Skill is larger than ${MAX_SKILL_BYTES / 1024 / 1024} MiB`);
    files.push({ path: relative, data, bytes: data.length, sha256: sha256(data), executable: entry.executable });
  }
  if (credentials.length) diagnostics.push(diagnostic('warning', 'credential-file', 'Files that usually hold credentials were left out of the export.', credentials));
  const skipped = tree.skipped.filter(s => s.startsWith(prefix)).map(s => s.slice(prefix.length));
  if (skipped.length) diagnostics.push(diagnostic('warning', 'skipped-folder', 'Installed packages were left out of the export; install them again where the skill is used.', skipped));
  return files;
}

const FIELD_NAMES = new Set([
  'name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools', 'disable-model-invocation', 'user-invocable',
  'disable-slash-command', 'argument-hint', 'arguments', 'when_to_use', 'paths', 'globs', 'disallowed-tools', 'model', 'effort',
  'context', 'agent', 'background', 'hooks', 'shell', 'icon', 'color'
]);

/** Translate frontmatter spellings into one policy. Hosts mostly share field names, so one reader covers all of them. */
function readFrontmatter(a, literals, diagnostics) {
  const metadata = {};
  for (const key of ['license', 'compatibility']) if (a[key] !== undefined && a[key] !== null && String(a[key]).trim()) metadata[key] = isPlainObject(a[key]) || Array.isArray(a[key]) ? JSON.stringify(a[key]) : String(a[key]);
  if (isPlainObject(a.metadata)) {
    const source = literals.get('metadata');
    const converted = [];
    metadata.metadata = Object.fromEntries(Object.entries(a.metadata).map(([key, value]) => {
      if (typeof value === 'string') return [key, value];
      converted.push(key);
      return [key, value !== null && typeof value === 'object' ? JSON.stringify(value) : source?.get?.(key) ?? String(value)];
    }));
    if (converted.length) diagnostics.push(diagnostic('info', 'metadata-converted', `The specification only allows text in metadata; converted: ${converted.join(', ')}.`));
  }

  const strings = value => (Array.isArray(value) ? value : typeof value === 'string' ? splitPatterns(value) : []).map(v => String(v).trim()).filter(Boolean);
  // YAML reads an unquoted [issue-number] as a list.
  const hint = a['argument-hint'];
  const opencode = a.metadata?.['opencode/autoinvoke'];
  const policy = {
    // Either setting is enough. A second field must never cancel a restriction.
    modelInvocable: !forbids(a['disable-model-invocation']) && !isNo(opencode),
    userInvocable: !isNo(a['user-invocable']) && !isYes(a['disable-slash-command']),
    argumentHint: hint === undefined || hint === null ? undefined : Array.isArray(hint) ? `[${hint.join(', ')}]` : String(hint),
    argumentNames: (Array.isArray(a.arguments) ? a.arguments : typeof a.arguments === 'string' ? a.arguments.split(/[\s,]+/) : []).map(String).filter(n => /^[A-Za-z_]\w{0,63}$/.test(n)).slice(0, MAX_ARGUMENT_NAMES),
    whenToUse: typeof a.when_to_use === 'string' ? a.when_to_use.trim() : undefined,
    paths: strings(a.paths ?? a.globs),
    allowedTools: a['allowed-tools'],
    disallowedTools: a['disallowed-tools'],
    model: a.model, effort: a.effort, context: a.context, agent: a.agent, background: a.background,
    hooks: a.hooks, shell: a.shell, icon: a.icon, color: a.color
  };

  const manual = a['disable-model-invocation'];
  if (forbids(manual) && !isYes(manual)) diagnostics.push(diagnostic('warning', 'unclear-setting', `disable-model-invocation is ${JSON.stringify(manual)}, which is neither yes nor no. Treated as yes, the safer reading.`));

  const extras = {};
  for (const key of Object.keys(a)) {
    if (FIELD_NAMES.has(key)) continue;
    const value = a[key];
    extras[key] = value !== null && typeof value === 'object' ? value : literals.get(key) ?? String(value);
  }
  return { metadata, policy, extras };
}

// Claude Code accepts these spellings; YAML 1.2 reads most of them as text.
// Missing one would silently make a manual-only skill automatic.
const isYes = value => /^\s*(?:true|yes|on|1)\s*$/i.test(String(value));
const isNo = value => /^\s*(?:false|no|off|0)\s*$/i.test(String(value));
/** For a restriction: anything that is set and not clearly "no" counts. */
const forbids = value => value !== undefined && value !== null && String(value).trim() !== '' && !isNo(value);

/** Split on commas, except inside braces as in "*.{ts,tsx}". */
function splitPatterns(value) {
  const parts = [''];
  let depth = 0;
  for (const c of value) {
    if (c === '{') depth++;
    else if (c === '}' && depth) depth--;
    if (c === ',' && !depth) parts.push(''); else parts[parts.length - 1] += c;
  }
  return parts;
}

/** The key under which case-insensitive file systems would look a path up. */
export const foldPath = file => file.replace(/\/$/, '').normalize('NFC').toLowerCase();

/** Settings files such as Codex's agents/openai.yaml carry policy outside SKILL.md. */
export function readSettings(file) {
  try { const value = parse(file.data.toString('utf8'), { maxAliasCount: 20 }); return value === null ? {} : value; } catch { return undefined; }
}

function sidecarForbidsModel(files) {
  return Object.values(PLATFORMS).some(({ sidecar }) => {
    const file = sidecar && files.find(f => f.path === sidecar.path);
    return file ? sidecar.isManualOnly(readSettings(file)) : false;
  });
}

function decode(data, name) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { throw new Error(name + ' is not valid UTF-8'); }
}

/** Always returns something: a stray byte or padding must not switch the checks off. */
function readableText(file) {
  const binary = file.data.includes(0) && !/\.(?:md|mdc|txt|[cm]?[jt]sx?|py|sh|bash|zsh|ps1|rb|pl|ya?ml|json|toml)$/i.test(file.path);
  return { content: file.data.toString('utf8', 0, MAX_SCANNED_TEXT), binary, complete: binary || file.bytes <= MAX_SCANNED_TEXT };
}

function reportScan(findings, file, diagnostics) {
  const messages = {
    secret: 'Looks like it contains a credential',
    invisible: 'Contains invisible characters that can hide instructions from a reviewer',
    'remote-code': 'Downloads a script and runs it immediately'
  };
  for (const rule of Object.keys(messages)) {
    const hits = findings.filter(f => f.rule === rule);
    if (hits.length) diagnostics.push(diagnostic('warning', rule, `${messages[rule]} (${[...new Set(hits.map(h => h.detail))].join(', ')}).`, hits.slice(0, 20).map(h => `${file}:${h.line}`)));
  }
}

function manifestsFor(tree, dir) {
  for (let folder = dir; ; folder = path.posix.dirname(folder)) {
    const prefix = folder && folder !== '.' ? folder + '/' : '';
    const found = MANIFESTS.filter(m => tree.entries.has(prefix + m));
    if (found.length || !prefix) return found;
  }
}

async function pluginNames(tree) {
  const names = new Set();
  for (const file of tree.entries.keys()) {
    if (!/(?:^|\/)(?:\.[a-z]+-plugin\/)?plugin\.json$/.test(file) || names.size > 200 || tree.entries.get(file).bytes > MAX_SCANNED_TEXT) continue;
    try {
      const { name } = JSON.parse(decode(await tree.read(file), file));
      if (typeof name === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(name)) names.add(name);
    } catch { /* A broken manifest only costs us the plugin prefix. */ }
  }
  return [...names].sort();
}

async function findLicense(tree, dir, files, declared) {
  const own = files.find(f => !f.path.includes('/') && isLicenseFile(f.path));
  let inherited = null;
  for (let folder = dir; !own && folder && folder !== '.';) {
    folder = path.posix.dirname(folder);
    const prefix = folder === '.' ? '' : folder + '/';
    const entry = [...tree.entries.values()].find(e => e.type === 'file' && path.posix.dirname(e.path) === (folder === '.' ? '.' : folder) && isLicenseFile(e.path) && e.bytes < MAX_SCANNED_TEXT);
    if (entry) { inherited = { path: entry.path, data: await tree.read(entry.path) }; break; }
    if (!prefix) break;
  }
  const license = resolveLicense({
    declared,
    own: own && { path: own.path, text: own.data.toString('utf8') },
    inherited: inherited && { path: inherited.path, text: inherited.data.toString('utf8') }
  });
  return { license, inheritedLicense: inherited?.data ?? null };
}

export function list(values, limit = 5) {
  const unique = [...new Set(values)];
  return unique.slice(0, limit).join(', ') + (unique.length > limit ? ` and ${unique.length - limit} more` : '');
}
