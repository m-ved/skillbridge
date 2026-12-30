// Some hosts run commands that they find in a skill's text while loading it.
import { segment } from './markdown.js';

/**
 * What a host runs, by `expands.commands` of its platform file. Both were
 * established with marker files, see docs/compatibility.md.
 *
 *   spaced    Claude Code: !`cmd` at the start of a line or after a space, and ```! blocks
 *   anywhere  OpenCode: every "!`" up to the next backtick, code blocks included, without
 *             asking. "Prefer `assert_eq!` over `assert!`" runs the word "over".
 */
const TRIGGERS = {
  spaced: /(?<=^|\s)!(?=`[^`]+`)/gm,
  anywhere: /!(?=`[^`]+`)/g
};

/**
 * Make a text safe to load. Wider code span delimiters mean the same to a
 * reader and match neither pattern, so prose keeps its exact meaning. Inside a
 * code block that is not possible, and a space has to separate the characters.
 *
 * @param {string} text
 * @param {'spaced'|'anywhere'} mode
 * @returns {{ text: string, spans: number, altered: number }} `altered` counts edits that change code
 */
export function disarm(text, mode) {
  let out = '', spans = 0, altered = 0;
  for (const { kind, text: part } of segment(text)) {
    const single = kind === 'code' && !part.startsWith('``');
    const command = mode === 'spaced' ? /(?:^|\s)!$/.test(out.slice(-2)) : out.endsWith('!');
    if (single && (command || (mode === 'anywhere' && part.endsWith('!`')))) {
      out += '`' + part + '`';
      spans++;
    } else out += part;
  }
  out = out.replace(TRIGGERS[mode], () => { altered++; return '! '; });
  if (mode === 'spaced') out = out.replace(/^([ \t]*`{3,}[ \t]*)!/gm, (_, fence) => { altered++; return fence; });
  return { text: out, spans, altered };
}
