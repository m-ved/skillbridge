// Find the host-specific constructs a skill's text depends on.
import { lineIndex } from '../lines.js';
import { segment } from '../markdown.js';
import { isAmbiguous, PLATFORMS, sourceTokens } from '../platforms/index.js';

const HOST_LABEL = /\b(?:Claude(?: Code)?|Codex|Cursor|Gemini(?: CLI)?|Copilot|OpenCode|Antigravity)\b/;
const alternatives = tokens => tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/**
 * Tool references in a Markdown text.
 *
 * `certain` is false for a common word that the text does not call a tool:
 * `Edit` may just as well be the label of a button.
 *
 * `kind` says what can be done about a reference:
 *   'name'  a plain mention in prose, which can be swapped for another name
 *   'code'  inside a code block or a longer code span, which is left as written
 *   'call'  written with arguments; they belong to the host too, so changing the
 *           name alone would produce a call that cannot work
 *
 * @returns {{ token: string, capability: string, platform: string, kind: 'name'|'code'|'call', start: number, end: number, line: number, qualified: boolean, certain: boolean }[]}
 */
export function findTools(text, platformIds, firstLine = 1) {
  const found = [];
  const lines = text.split('\n'), lineOf = lineIndex(text, firstLine), aboutHost = new Map();
  const mentionsHost = line => {
    if (!aboutHost.has(line)) aboutHost.set(line, HOST_LABEL.test(lines[line - firstLine] ?? ''));
    return aboutHost.get(line);
  };
  const segments = segment(text, firstLine);
  for (const id of platformIds) {
    const tokens = sourceTokens(PLATFORMS[id]);
    const names = [...tokens.keys()];
    const distinct = names.filter(t => !isAmbiguous(t)), words = names.filter(isAmbiguous);
    if (!names.length) continue;
    const any = distinct.length ? alternatives(distinct) : '(?!)';
    const mention = new RegExp(`(?<![\\w$./:@-])(?:(?<distinct>${any})(?![\\w/:=-]|\\.\\w)|(?<word>${words.length ? alternatives(words) : '(?!)'})(?= tool\\b))(?<call>\\()?`, 'g');
    const inCode = new RegExp(`(?<![\\w$./:@-])(?:(?<distinct>${any})(?![\\w/:-]|\\.\\w)|(?<word>${words.length ? alternatives(words) : '(?!)'})(?=\\())`, 'g');

    let offset = 0;
    for (const seg of segments) {
      const add = (token, kind, from, length) => {
        const end = offset + from + length;
        const line = lineOf(offset + from);
        found.push({
          token, capability: tokens.get(token), platform: id, kind, start: offset + from, end, line,
          certain: !isAmbiguous(token) || /^ tool\b/.test(text.slice(end, end + 6)),
          // "In Claude Code, use X" is about that host. Rewriting it would make it false.
          qualified: mentionsHost(line)
        });
      };
      if (seg.kind === 'text') {
        for (const m of seg.text.matchAll(mention)) {
          const token = m.groups.distinct ?? m.groups.word;
          add(token, m.groups.call ? 'call' : 'name', m.index, token.length);
        }
      } else if (seg.kind === 'code' && tokens.has(seg.content)) add(seg.content, 'name', 0, seg.text.length);
      else if (seg.kind === 'code' || seg.kind === 'fence') {
        for (const m of seg.text.matchAll(inCode)) {
          const called = /^\s*[({]/.test(seg.text.slice(m.index + m[0].length, m.index + m[0].length + 4));
          add(m.groups.distinct ?? m.groups.word, called ? 'call' : 'code', m.index, m[0].length);
        }
      }
      offset += seg.text.length;
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

function withOffsets(segments) {
  let offset = 0;
  return segments.map(seg => {
    const placed = { ...seg, offset };
    offset += seg.text.length;
    return placed;
  });
}

const SUBSTITUTIONS = [
  ['arguments', /(?<!\\)\$ARGUMENTS(?:\[\d+\])?/g],
  ['skill-dir', /\$(?:\{CLAUDE_SKILL_DIR\}|CLAUDE_SKILL_DIR\b)/g],
  ['project-dir', /\$(?:\{CLAUDE_PROJECT_DIR\}|CLAUDE_PROJECT_DIR\b)/g],
  ['plugin-dir', /\$(?:\{CLAUDE_PLUGIN_(?:ROOT|DATA)\}|CLAUDE_PLUGIN_(?:ROOT|DATA)\b)/g],
  ['session', /\$\{CLAUDE_(?:SESSION_ID|EFFORT)\}/g]
];

/** Claude Code placeholders and load-time commands. Other hosts pass these through as literal text. */
export function findSubstitutions(text, { firstLine = 1, argumentNames = [], takesArguments = false } = {}) {
  const found = [];
  const named = argumentNames.length ? new RegExp(`(?<!\\\\)\\$(?:${argumentNames.join('|')})\\b`, 'g') : null;
  let hasArguments = takesArguments || argumentNames.length > 0;
  const lineOf = lineIndex(text, firstLine), segments = withOffsets(segment(text, firstLine));
  for (const seg of segments) {
    if (seg.kind === 'comment') continue;
    const add = (kind, match) => found.push({ kind, token: match[0].trim(), line: lineOf(seg.offset + match.index) });
    for (const [kind, pattern] of SUBSTITUTIONS) for (const m of seg.text.matchAll(pattern)) add(kind, m);
    if (named) for (const m of seg.text.matchAll(named)) add('arguments', m);
    if (seg.kind === 'fence' && /^[ \t]*```!/.test(seg.text)) add('command', seg.text.match(/^[ \t]*```!/));
  }
  // A code span preceded by "!" at the start of a line or after a space.
  for (const m of text.matchAll(/(?:^|(?<=[ \t]))!`[^`\n]+`/gm)) found.push({ kind: 'command', token: m[0], line: lineOf(m.index) });
  hasArguments ||= found.some(f => f.kind === 'arguments');
  // $1 is far more often awk or shell than a skill argument, so it only counts
  // when the skill is known to take arguments.
  if (hasArguments) {
    for (const seg of segments) {
      if (seg.kind === 'fence' || seg.kind === 'comment') continue;
      for (const m of seg.text.matchAll(/(?<![\\\w$])\$\d(?![\d.,]*\d|\w)/g)) found.push({ kind: 'arguments', token: m[0], line: lineOf(seg.offset + m.index) });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

const PATTERNS = [
  ['host-path', /(?<![\w/])(?:~\/|\.\/|\$HOME\/)?\.(claude|cursor|codex|gemini|opencode|antigravity|pi|copilot)\/[\w./*<>{}-]*/g],
  ['host-command', /(?<![\w/.~:<-])\/(?:plugin|agents|hooks|compact|clear|mcp|permissions)(?![\w/.-])/g],
  ['host-feature', /\bBugbot\b|\bCursor (?:Automations?|cloud agents?)\b/gi],
  ['agent-fields', /\b(?:subagent_type|run_in_background|cloud_base_branch|fork_turns)\b/g],
  ['model-choice', /\bmodel["'`]?\s*[:=]\s*["'`]?(?:opus|sonnet|haiku|fable|claude-|gpt-|gemini-|composer|o[34]\b)[\w.-]*/gi]
];

/** Other host-bound text that has no translation and needs a person to look at it. */
export function findHostText(text, firstLine = 1) {
  const found = [], lineOf = lineIndex(text, firstLine);
  for (const [kind, pattern] of PATTERNS) {
    for (const m of text.matchAll(pattern)) found.push({ kind, token: m[0], host: kind === 'host-path' ? '.' + m[1] : null, line: lineOf(m.index) });
  }
  return found;
}
