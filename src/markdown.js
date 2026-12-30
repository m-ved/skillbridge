// A small, lossless Markdown segmenter.
//
// The compiler only needs to know which characters are prose and which are
// code, links or comments. Joining every segment's text always reproduces the
// input exactly; a test enforces that.

const FENCE = /^((?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}|~{3,})(.*)$/;
// Order matters: a code span wins over anything inside it.
const INLINE = /(?<comment><!--[\s\S]*?-->)|(?<!`)(?<ticks>`+)(?!`)(?<code>(?:(?!\n[ \t]*\n)[\s\S])*?[^`])\k<ticks>(?!`)|(?<link>\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"\n]*")?\))|(?<url>\bhttps?:\/\/[^\s<>)\]]+)/g;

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
    else segments.push(...inline(buffer, start));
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
  for (const match of text.matchAll(INLINE)) {
    push('text', text.slice(index, match.index));
    const { comment, code, link } = match.groups;
    if (comment) push('comment', match[0]);
    else if (code !== undefined) push('code', match[0], code.trim());
    else if (link) push('link', match[0], link.slice(2, -1).replace(/\s+"[^"\n]*"$/, ''));
    else push('url', match[0]);
    index = match.index + match[0].length;
  }
  push('text', text.slice(index));
  return out;
}
