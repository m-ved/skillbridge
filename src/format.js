import { parseDocument, stringify } from 'yaml';

export const STANDARD_FIELDS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseSkill(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = clean.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/);
  if (!match) throw new Error('SKILL.md must begin with YAML frontmatter delimited by ---');
  const document = parseDocument(match[1], { strict: true, uniqueKeys: true });
  if (document.errors.length || document.warnings.length) throw new Error('Invalid or unsupported YAML: ' + [...document.errors, ...document.warnings].map(e => e.message.split('\n')[0]).join('; '));
  const attributes = document.toJS({ maxAliasCount: 20 });
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) throw new Error('Skill metadata must be a YAML mapping');
  validateMetadata(attributes);
  return { attributes, body: match[2] };
}

export function validateMetadata(a, { folderName } = {}) {
  if (typeof a.name !== 'string' || a.name.length > 64 || !NAME.test(a.name)) throw new Error('Invalid name: use lowercase letters, numbers and single hyphens, maximum 64 characters');
  if (typeof a.description !== 'string' || !a.description.trim() || a.description.length > 1024) throw new Error('Description must be a non-empty string, maximum 1024 characters');
  if (folderName && folderName !== a.name) throw new Error('Skill folder name must match the metadata name');
  for (const key of ['license', 'compatibility']) {
    if (a[key] !== undefined && typeof a[key] !== 'string') throw new Error(key + ' must be a string');
  }
  if (a.compatibility?.length > 500) throw new Error('compatibility exceeds 500 characters');
  if (a.metadata !== undefined && (!a.metadata || typeof a.metadata !== 'object' || Array.isArray(a.metadata) || Object.values(a.metadata).some(v => typeof v !== 'string'))) throw new Error('metadata must map strings to strings');
  return a;
}

export function printSkill(attributes, body) {
  return '---\n' + stringify(attributes, { lineWidth: 0 }) + '---\n' + body.trimStart().trimEnd() + '\n';
}

export function splitMarkdown(text) {
  // Protect fenced code blocks from semantic rewrites. Inline code can be
  // intentionally mapped by the compiler when it exactly matches a tool token.
  const segments = [];
  let fence = null, buffer = '';
  for (const line of text.split(/(?<=\n)/)) {
    const start = line.replace(/\n$/, '').match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!fence && start) {
      if (buffer) segments.push({ code: false, text: buffer });
      buffer = line;
      fence = { ch: start[1][0], length: start[1].length };
    } else if (fence && start && start[1][0] === fence.ch && start[1].length >= fence.length && !start[2].trim()) {
      buffer += line;
      segments.push({ code: true, text: buffer });
      buffer = '';
      fence = null;
    } else buffer += line;
  }
  if (buffer) segments.push({ code: !!fence, text: buffer });
  return segments;
}
