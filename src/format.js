// Reading, validating and printing SKILL.md files.
import { isMap, isScalar, parseDocument, stringify } from 'yaml';

/** The only frontmatter fields the Agent Skills specification defines. */
export const SPEC_FIELDS = Object.freeze(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
export const LIMITS = Object.freeze({ name: 64, description: 1024, compatibility: 500 });
const MAX_FRONTMATTER = 64 * 1024;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRONTMATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/**
 * Split a SKILL.md into frontmatter and body.
 *
 * Throws only when the file cannot be understood at all. Whether the metadata
 * is *valid* is a separate question, answered by `checkMetadata`, so that a
 * skill with a fixable problem can still be inspected.
 *
 * @returns {{ attributes: Record<string, unknown>, literals: Map<string, unknown>, body: string, bodyLine: number }}
 *   `literals` holds scalars as the author typed them, so `version: 1.0` stays "1.0" and not "1".
 */
export function parseSkill(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = clean.match(FRONTMATTER);
  if (!match) throw new Error('SKILL.md must begin with YAML frontmatter delimited by ---');
  if (match[1].length > MAX_FRONTMATTER) throw new Error(`Frontmatter is larger than ${MAX_FRONTMATTER / 1024} KiB`);
  const document = parseDocument(match[1], { strict: true, uniqueKeys: true });
  const problems = [...document.errors, ...document.warnings];
  if (problems.length) throw new Error('Invalid YAML frontmatter: ' + problems.map(e => e.message.split('\n')[0]).join('; '));
  const parsed = document.toJS({ maxAliasCount: 20 });
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Skill frontmatter must be a YAML mapping');
  if (isCyclic(parsed)) throw new Error('YAML frontmatter refers to itself');
  return {
    attributes: Object.assign(Object.create(null), parsed),
    literals: isMap(document.contents) ? literalScalars(document.contents) : new Map(),
    body: clean.slice(match[0].length),
    bodyLine: match[0].split('\n').length
  };
}

function isCyclic(value) {
  try { JSON.stringify(value); return false; } catch { return true; }
}

function literalScalars(map) {
  const out = new Map();
  for (const { key, value } of map.items) {
    const name = String(isScalar(key) ? key.value : key);
    if (isScalar(value)) out.set(name, typeof value.value === 'string' ? value.value : value.source ?? String(value.value));
    else if (isMap(value)) out.set(name, literalScalars(value));
  }
  return out;
}

/** Every specification violation in one pass, so authors do not fix them one at a time. */
export function checkMetadata(a, { folderName, extraFields = [] } = {}) {
  const problems = [];
  const text = (key, limit) => {
    if (typeof a[key] !== 'string' || !a[key].trim()) problems.push(`${key} must be a non-empty string`);
    else if (a[key].length > limit) problems.push(`${key} is ${a[key].length} characters; the limit is ${limit}`);
  };
  text('name', LIMITS.name);
  if (typeof a.name === 'string' && a.name && !NAME.test(a.name)) problems.push('name may only contain lowercase letters, numbers and single hyphens');
  if (folderName !== undefined && folderName !== a.name) problems.push(`folder name "${folderName}" must match name "${a.name}"`);
  text('description', LIMITS.description);
  if (a.license !== undefined && typeof a.license !== 'string') problems.push('license must be a string');
  if (a.compatibility !== undefined) text('compatibility', LIMITS.compatibility);
  if (a['allowed-tools'] !== undefined && typeof a['allowed-tools'] !== 'string') problems.push('allowed-tools must be a space-separated string');
  if (a.metadata !== undefined && (!isPlainObject(a.metadata) || Object.values(a.metadata).some(v => typeof v !== 'string'))) problems.push('metadata must map strings to strings');
  const allowed = new Set([...SPEC_FIELDS, ...extraFields]);
  const unknown = Object.keys(a).filter(k => !allowed.has(k));
  if (unknown.length) problems.push(`fields outside the Agent Skills specification: ${unknown.join(', ')}`);
  return problems;
}

export function isPlainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
export function isValidName(name) { return typeof name === 'string' && name.length <= LIMITS.name && NAME.test(name); }

export function slugify(value) {
  return String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, LIMITS.name).replace(/^-+|-+$/g, '');
}

export function printSkill(attributes, body) {
  const content = body.replace(/^\n+/, '').trimEnd();
  return '---\n' + stringify(attributes, { lineWidth: 0 }) + '---\n' + (content ? '\n' + content + '\n' : '');
}
