// Some hosts run commands that they find in a skill's text while loading it.
import { segment } from './markdown.js';

/**
 * Every known way in which a host turns text of a skill into a command. A
 * platform file lists the ones that apply to it under `expands.commands`. All
 * were established with marker files, see docs/compatibility.md.
 *
 *   claude-inline  !`cmd` at the start of a line or after a space
 *   claude-block   three backticks followed by "!", anywhere, even inside another code block
 *   opencode       every "!`" up to the next backtick, code included, without asking:
 *                  "Prefer `assert_eq!` over `assert!`" runs the word "over"
 */
const TRIGGERS = {
  'claude-inline': /(?<=^|\s)!(?=`[^`]+`)/gm,
  'claude-block': /(?<=`{3})!/g,
  opencode: /!(?=`[^`]+`)/g
};
export const MECHANISMS = Object.freeze(Object.keys(TRIGGERS));

/**
 * Make a text safe to load. Wider code span delimiters mean the same to a
 * reader and match no trigger, so prose keeps its exact meaning. A block loses
 * its trigger to a space before the "!", which is not part of its code. Only
 * "!`" inside a code block has no such form; there a space changes the code.
 *
 * @param {string} text
 * @param {readonly string[]} mechanisms
 * @returns {{ text: string, harmless: number, altered: number }} `altered` counts edits that change code
 */
export function disarm(text, mechanisms) {
  const inline = mechanisms.includes('claude-inline'), anywhere = mechanisms.includes('opencode');
  let out = '', harmless = 0, altered = 0;
  for (const { kind, text: part } of segment(text)) {
    const single = kind === 'code' && !part.startsWith('``');
    if (single && ((inline && /(?:^|\s)!$/.test(out.slice(-2))) || (anywhere && (out.endsWith('!') || part.endsWith('!`'))))) {
      out += '`' + part + '`';
      harmless++;
    } else out += part;
  }
  if (mechanisms.includes('claude-block')) out = out.replace(TRIGGERS['claude-block'], () => { harmless++; return ' !'; });
  for (const name of ['claude-inline', 'opencode']) if (mechanisms.includes(name)) out = out.replace(TRIGGERS[name], () => { altered++; return '! '; });
  return { text: out, harmless, altered };
}
