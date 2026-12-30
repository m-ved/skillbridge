import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseSkill, printSkill, STANDARD_FIELDS, splitMarkdown, validateMetadata } from './format.js';
import { detectPlatform, PLATFORMS, TARGETS } from './platforms.js';

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 1000;
const CLAUDE_RULES = [
  [/`AskUserQuestion`|\bAskUserQuestion\b/g, 'the available user-question mechanism', 'user-input'],
  [/`Task`(?: tool)?|\bTask tool\b/g, 'authorized subagent interface', 'delegation'],
  [/`TodoWrite`|\bTodoWrite\b/g, 'a structured task checklist', 'task-tracking'],
  [/`Read`/g, 'the available read-only file inspection tool', 'read-file'],
  [/`Edit`/g, 'the available file editing tool', 'edit-file'],
  [/`Write`/g, 'the available file writing tool', 'write-file'],
  [/`Grep`/g, 'the available text search tool', 'search-text'],
  [/`Glob`/g, 'the available file discovery tool', 'find-files'],
  [/`Bash`/g, 'the available shell execution tool', 'shell'],
  [/`WebSearch`|\bWebSearch\b/g, 'an available web search tool', 'web-search'],
  [/`WebFetch`|\bWebFetch\b/g, 'an available web retrieval tool', 'web-fetch']
];
const CURSOR_RULES = [
  [/`AskQuestion`|\bAskQuestion\b/g, 'the available user-question mechanism', 'user-input'],
  [/`Task`(?: tool)?|\bTask tool\b/g, 'authorized subagent interface', 'delegation'],
  [/\btodolist tool\b/gi, 'available task-tracking mechanism', 'task-tracking']
];
const SOURCE_ADAPTERS = Object.freeze({ 'claude-code': CLAUDE_RULES, cursor: CURSOR_RULES });
const BLOCKERS = [
  ['dynamic-shell', /^\s*!`/m, 'Host-side dynamic shell interpolation is not translated; review and replace manually.'],
  ['dynamic-arguments', /\$ARGUMENTS\b|\$[1-9]\b|\$\{CLAUDE_SESSION_ID\}/, 'Host-specific argument or session substitution may not work; provide equivalent values explicitly.'],
  ['host-path', /(?:~\/|\.\/)?\.(?:claude|cursor|codex|gemini|opencode|antigravity)\//, 'Host-specific configuration path remains; review before use.'],
  ['host-command', /(?:^|[\s`])\/(?:plugin|agents|tasks|hooks|compact|clear|setup-pstack)(?=[\s:`]|$)/m, 'Host-specific slash command remains; review before use.'],
  ['agent-routing', /\b(?:subagent_type|run_in_background|reasoning_effort|Bugbot|bugbot)\b/, 'Host-specific agent routing or automation configuration remains; verify or adapt it manually.'],
  ['host-model', /\b(?:claude-(?:opus|sonnet|haiku)|gpt-[456](?:[.\w-]*)?|gemini-[1-9](?:[.\w-]*)?)\b/i, 'Model identifier remains; verify availability and intent.']
];

function diagnostic(code, message, details = {}) {
  return { code, severity: 'warning', message, ...details };
}
function sha(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex'); }

async function sourceFolder(input) {
  const absolute = path.resolve(input);
  const stat = await fs.lstat(absolute);
  if (stat.isSymbolicLink()) throw new Error('Source cannot be a symbolic link');
  if (stat.isFile() && path.basename(absolute) === 'SKILL.md') return path.dirname(absolute);
  if (stat.isDirectory()) return absolute;
  throw new Error('Source must be a skill directory or SKILL.md');
}

async function inventory(root) {
  const files = [];
  let bytes = 0;
  async function walk(dir, relative = '') {
    const names = await fs.readdir(dir);
    for (const name of names.sort()) {
      if (name === '.git' || name === '.DS_Store' || name === 'node_modules') continue;
      const file = path.join(dir, name);
      const rel = relative ? relative + '/' + name : name;
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) throw new Error('Symlink not supported: ' + rel);
      if (stat.isDirectory()) { await walk(file, rel); continue; }
      if (!stat.isFile()) throw new Error('Unsupported non-regular resource: ' + rel);
      bytes += stat.size;
      if (bytes > MAX_BYTES || files.length >= MAX_FILES) throw new Error('Input exceeds 50 MiB or 1,000 files');
      const data = await fs.readFile(file);
      files.push({ path: rel, data, sha256: sha(data), bytes: data.length, executable: !!(stat.mode & 0o111) });
    }
  }
  await walk(root);
  return files;
}

function normalize(source, platform) {
  const warnings = [];
  const changes = [];
  const attributes = Object.create(null);
  const removed = Object.create(null);
  for (const [key, value] of Object.entries(source.attributes)) {
    if (STANDARD_FIELDS.has(key) && key !== 'allowed-tools') attributes[key] = value;
    else {
      removed[key] = value;
      warnings.push(diagnostic('frontmatter:' + key, 'Host-specific or unsupported field is recorded in the report, not enabled in exported skills.', { field: key }));
    }
  }
  let body = source.body;
  if (SOURCE_ADAPTERS[platform]) {
    // Match high-confidence source tool tokens only. No regex changes inside fences.
    // Dynamic interpolation must survive verbatim so it cannot turn into an executable rewrite.
    const segments = splitMarkdown(body);
    for (const segment of segments) {
      if (segment.code) continue;
      let text = segment.text;
      for (const [pattern, replacement, capability] of SOURCE_ADAPTERS[platform]) {
        let count = 0;
        text = text.replace(pattern, (match) => { count++; return replacement; });
        if (count) changes.push({ type: 'tool-to-capability', capability, count });
      }
      segment.text = text;
    }
    body = segments.map(s => s.text).join('');
  }
  for (const [code, pattern, message] of BLOCKERS) {
    if (pattern.test(body)) warnings.push(diagnostic(code, message));
  }
  return { attributes, body, removed, warnings, changes };
}

function render(normalized, target) {
  const notes = [
    'Use only tools and permissions actually available in the active environment.',
    'If a required capability is unavailable, explain the limitation and ask for a safe alternative. Do not invent a tool or silently skip a required step.',
    ...PLATFORMS[target].hints
  ];
  if (normalized.warnings.some(w => !w.code.startsWith('frontmatter:'))) notes.push('Some source instructions may require manual adaptation. Review the accompanying conversion report before relying on them.');
  if (Object.keys(normalized.removed).length) notes.push('Source-specific metadata was omitted; review the conversion report for removed invocation, permission, or runtime controls.');
  return printSkill(normalized.attributes, '## Runtime compatibility\n\n' + notes.map(n => '- ' + n).join('\n') + '\n\n' + normalized.body);
}

export async function inspectSkill(input, options = {}) {
  const root = await sourceFolder(input);
  const files = await inventory(root);
  const skill = files.find(f => f.path === 'SKILL.md');
  if (!skill) throw new Error('No SKILL.md found at the source root');
  const parsed = parseSkill(skill.data.toString('utf8'));
  const detected = detectPlatform(root, parsed.attributes, parsed.body);
  const platform = options.source && options.source !== 'auto' ? options.source : detected.platform;
  if (platform !== 'unknown' && !TARGETS.includes(platform)) throw new Error('Unknown source platform: ' + platform);
  const normalized = normalize(parsed, platform);
  if (platform === 'unknown') normalized.warnings.unshift(diagnostic('unknown-platform', 'Source platform could not be identified. Pass --source explicitly for semantic mappings.'));
  if (!SOURCE_ADAPTERS[platform] && platform !== 'universal' && platform !== 'unknown') normalized.warnings.push(diagnostic('limited-source-adapter', 'This source platform has metadata normalization only in v0.1; body instructions are preserved for manual review.'));
  if (path.basename(root) !== parsed.attributes.name) normalized.warnings.push(diagnostic('folder-name', 'The export folder will use the declared skill name.'));
  if (files.some(f => f.executable || /^(scripts|hooks)\//.test(f.path))) normalized.warnings.push(diagnostic('bundled-code', 'Bundled scripts or hooks were copied without execution or security audit; review before running.'));
  return { root, files, parsed, normalized, detected: { platform, evidence: options.source && options.source !== 'auto' ? 'explicit selection' : detected.evidence } };
}

export async function compileSkill(input, { source = 'auto', targets = TARGETS, output, dryRun = false } = {}) {
  if (!Array.isArray(targets) || !targets.length || targets.some(t => !TARGETS.includes(t))) throw new Error('Unknown or empty target list. Choose from: ' + TARGETS.join(', '));
  targets = [...new Set(targets)];
  const info = await inspectSkill(input, { source });
  const { normalized, files } = info;
  const report = {
    schemaVersion: 1, compilerVersion: '0.1.0', skill: normalized.attributes.name,
    source: info.detected, targets,
    status: normalized.warnings.length ? 'review-required' : 'portable-format',
    appliedChanges: normalized.changes,
    omittedFrontmatter: normalized.removed,
    diagnostics: normalized.warnings,
    files: files.map(({ path, sha256, bytes, executable }) => ({ path, sha256, bytes, executable })),
    note: 'Static conversion only. Outputs have not been executed or verified in host agents.'
  };
  const bundles = new Map(targets.map(t => [t, render(normalized, t)]));
  for (const value of bundles.values()) validateMetadata(parseSkill(value).attributes, { folderName: normalized.attributes.name });
  if (dryRun) return { report, bundles, output: null };
  if (!output) throw new Error('An output directory is required');
  const destination = path.resolve(output);
  const root = await fs.realpath(info.root);
  // Never overwrite source files, write within source, or replace an existing destination.
  const realParent = await fs.realpath(path.dirname(destination));
  const resolvedDestination = path.join(realParent, path.basename(destination));
  if (resolvedDestination === root || resolvedDestination.startsWith(root + path.sep) || root.startsWith(resolvedDestination + path.sep)) throw new Error('Output must not overlap source');
  try { await fs.lstat(resolvedDestination); throw new Error('Output already exists: ' + destination); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const staging = await fs.mkdtemp(path.join(realParent, '.skillbridge-'));
  try {
    for (const [target, content] of bundles) {
      const dir = path.join(staging, target, normalized.attributes.name);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'SKILL.md'), content);
      for (const f of files) {
        if (f.path === 'SKILL.md') continue;
        const dest = path.join(dir, ...f.path.split('/'));
        await fs.mkdir(path.dirname(dest), { recursive: true });
        // Preserve only owner read/write and executable bit; never copy privileged modes.
        await fs.writeFile(dest, f.data, { mode: f.executable ? 0o755 : 0o644, flag: 'wx' });
      }
    }
    await fs.writeFile(path.join(staging, 'conversion-report.json'), JSON.stringify(report, null, 2) + '\n');
    // Exclusive reservation avoids replacing an output created during conversion.
    await fs.mkdir(resolvedDestination);
    try {
      for (const entry of await fs.readdir(staging)) await fs.rename(path.join(staging, entry), path.join(resolvedDestination, entry));
    } catch (error) {
      // Do not delete a potentially user-modified output; preserve it for recovery.
      throw new Error('Output may be partial at ' + resolvedDestination + ': ' + error.message);
    }
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
  return { report, bundles, output: resolvedDestination };
}
