// A small, lossless Markdown segmenter.
//
// The compiler only needs to know which characters are prose and which are
// code, links or comments. Joining every segment's text always reproduces the
// input exactly; a test enforces that.

const FENCE = /^((?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}|~{3,})(.*)$/;
// Order matters: a code span wins over anything inside it. A comment is matched
// by its start only, because a lazy search for a missing end is quadratic.
const INLINE = /(?<comment><!--)|(?<!`)(?<ticks>`+)(?!`)(?<code>(?:(?!\n[ \t]*\n)[\s\S])*?[^`])\k<ticks>(?!`)|(?<link>\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"\n]*")?\))|(?<url>\bhttps?:\/\/[^\s<>)\]]+)/g;

/**
 * @typedef {{ kind: 'text'|'fence'|'code'|'comment'|'link'|'url', text: string, line: number, content?: string }} Segment
 *   `content` is the code span without backticks, or the link destination.
 */

/** @returns {Segment[]} */
export function segment(markdown, firstLine = 1) {
  const segments = [];
  let line = firstLine, buffer = '', start = line, fence = null;
  const flush = kind => {
    if (!buffer) return;
    if (kind === 'fence') segments.push({ kind, text: buffer, line: start });
    else for (const part of inline(buffer, start)) segments.push(part);
    buffer = '';
  };
  for (const row of markdown.split(/(?<=\n)/)) {
    const mark = row.replace(/\n$/, '').match(FENCE);
    if (!fence && mark && !(mark[2][0] === '`' && mark[3].includes('`'))) {
      flush('text');
      start = line;
      fence = mark[2];
      buffer = row;
    } else if (fence && mark && mark[2][0] === fence[0] && mark[2].length >= fence.length && !mark[3].trim()) {
      buffer += row;
      flush('fence');
      start = line + 1;
      fence = null;
    } else {
      if (!buffer) start = line;
      buffer += row;
    }
    line++;
  }
  flush(fence ? 'fence' : 'text');
  return segments;
}

function inline(text, firstLine) {
  const out = [];
  let index = 0, line = firstLine;
  const push = (kind, value, content) => {
    if (!value) return;
    out.push({ kind, text: value, line, ...(content === undefined ? {} : { content }) });
    line += value.split('\n').length - 1;
  };
  const lastEnd = text.lastIndexOf('-->');
  const pattern = new RegExp(INLINE);
  for (let match; (match = pattern.exec(text));) {
    const { comment, code, link } = match.groups;
    if (comment && lastEnd < match.index) continue;
    push('text', text.slice(index, match.index));
    if (comment) {
      pattern.lastIndex = text.indexOf('-->', match.index) + 3;
      push('comment', text.slice(match.index, pattern.lastIndex));
      index = pattern.lastIndex;
      continue;
    }
    if (code !== undefined) push('code', match[0], code.trim());
    else if (link) push('link', match[0], link.slice(2, -1).replace(/\s+"[^"\n]*"$/, ''));
    else push('url', match[0]);
    index = match.index + match[0].length;
  }
  push('text', text.slice(index));
  return out;
}
