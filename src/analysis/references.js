// What a skill needs beyond its own SKILL.md: bundled files, files elsewhere, and other skills.
import path from 'node:path';
import { lineIndex } from '../lines.js';
import { segment } from '../markdown.js';

const BUNDLED = /^(?:references|scripts|assets|templates|resources|examples)\/[\w./-]+$/;
const EXTENSION = /[\w-]\.\w{1,10}$/;

/**
 * @param {{ text: string, firstLine: number, dir: string, own: Set<string>, tree: Map<string, unknown>, skillDirs: Map<string, string> }} input
 *   `dir` is the skill folder; `skillDirs` maps every skill folder in the source to its skill name.
 */
export function findFileReferences({ text, firstLine, dir, own, tree, skillDirs }) {
  const missing = [], outside = [], skills = [];
  for (const seg of segment(text, firstLine)) {
    if (seg.kind !== 'link' && seg.kind !== 'code') continue;
    const target = cleanTarget(seg.content);
    if (!target) continue;
    // A link is always a reference. A code span is one only when it clearly names a bundled file.
    if (seg.kind === 'code' && !(BUNDLED.test(target.replace(/^\.\//, '')) && EXTENSION.test(target)) && !/^\.\.\/[\w./-]+$/.test(target)) continue;
    const resolved = path.posix.normalize(path.posix.join(dir || '.', target)).replace(/^\.\//, '').replace(/\/$/, '');
    const inside = !dir ? !resolved.startsWith('..') : resolved === dir || resolved.startsWith(dir + '/');
    const item = { target: seg.content, line: seg.line };
    const exists = (set, file) => set.has(file) || [...set.keys()].some(p => p.startsWith(file + '/'));
    if (inside) {
      const relative = dir ? resolved.slice(dir.length + 1) : resolved;
      if (!relative || relative === '.' || exists(own, relative)) continue;
      // `scripts/build.js` in prose is often a path in the repository, not in the skill.
      if (seg.kind === 'link' || !dir) missing.push(item);
      else if (exists(tree, path.posix.normalize(target))) outside.push({ ...item, exists: true });
      else if (exists(own, relative.split('/')[0])) missing.push(item);
      continue;
    }
    const other = [...skillDirs].filter(([folder]) => folder && (resolved === folder || resolved.startsWith(folder + '/'))).sort((a, b) => b[0].length - a[0].length)[0];
    if (other) skills.push({ name: other[1], line: seg.line, form: 'link', target: seg.content, portable: target.startsWith(`../${other[1]}/`) || target === `../${other[1]}` });
    else outside.push({ ...item, exists: exists(tree, resolved) });
  }
  return { missing, outside, skills };
}

function cleanTarget(value) {
  let target = value.replace(/^<|>$/g, '').replace(/[?#].*$/, '');
  if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/|~)/i.test(target) || /[\s*{}<>$|]/.test(target)) return null;
  try { target = decodeURIComponent(target); } catch { return null; }
  return target.includes('/') || /\.\w+$/.test(target) ? target : null;
}

// Loose on purpose and bounded: every match is looked up in the list of known names.
const NAME = '[a-z0-9][a-z0-9-]{0,63}';
const QUALIFIED = new RegExp(`(?<![\\w/.-])([a-z0-9][a-z0-9-]{0,63}):(${NAME})(?![\\w:-])`, 'g');
const FORMS = [
  ['command', new RegExp(`(?<![\\w/.~:$<-])/(${NAME})(?![\\w/-]|\\.\\w)`, 'g')],
  ['name', new RegExp(`\\*\\*/?(${NAME})\\*\\*`, 'g')],
  // Undecorated, only a hyphenated name is distinctive enough: "the review skill" may be any skill.
  ['name', /(?<![\w/.-])([a-z0-9]{1,64}-[a-z0-9-]{1,63}) skill\b/g]
];

/** References to other skills of the same source, by the ways authors actually write them. */
export function findSkillReferences(text, { self, names, plugins = [], firstLine = 1 }) {
  const known = new Set(names), prefixes = new Set(plugins);
  const found = [], unknown = [];
  for (const seg of segment(text, firstLine)) {
    if (seg.kind === 'comment' || seg.kind === 'url' || seg.kind === 'link') continue;
    const lineOf = lineIndex(seg.text, seg.line);
    for (const m of seg.text.matchAll(QUALIFIED)) {
      if (!prefixes.has(m[1]) || m[2] === self) continue;
      (known.has(m[2]) ? found : unknown).push({ name: m[2], line: lineOf(m.index), form: 'qualified', text: m[0] });
    }
    if (seg.kind === 'fence') continue;
    const add = (name, line, form) => { if (name !== self && known.has(name)) found.push({ name, line, form }); };
    if (seg.kind === 'code') add(seg.content.replace(/^\//, ''), seg.line, seg.content.startsWith('/') ? 'command' : 'name');
    else for (const [form, pattern] of FORMS) for (const m of seg.text.matchAll(pattern)) add(m[1], lineOf(m.index), form);
  }
  return { found, unknown };
}
