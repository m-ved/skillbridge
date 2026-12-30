// A small unified diff, so that a preview needs no external program.
const MAX_CELLS = 25_000_000;

export function unifiedDiff(before, after, fromName, toName, context = 3) {
  if (before === after) return '';
  const lines = text => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
  const a = lines(before), b = lines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const same = part => part.map(t => [' ', t]);
  const rows = same(a.slice(0, head)).concat(compare(a.slice(head, a.length - tail), b.slice(head, b.length - tail)), same(a.slice(a.length - tail)));

  const out = [`--- ${fromName}`, `+++ ${toName}`];
  let oldLine = 1, newLine = 1, hunk = null, quiet = 0;
  const close = () => {
    if (!hunk) return;
    const kept = hunk.rows.slice(0, hunk.rows.length - Math.max(0, quiet - context));
    const count = sign => kept.filter(([s]) => s === ' ' || s === sign).length;
    // An empty side starts at line 0, as in GNU diff.
    const range = (first, sign) => `${count(sign) ? first : first - 1},${count(sign)}`;
    out.push(`@@ -${range(hunk.old, '-')} +${range(hunk.new, '+')} @@`);
    for (const [sign, text] of kept) out.push(sign + text);
    hunk = null;
  };
  rows.forEach(([sign, text], index) => {
    if (sign !== ' ' && !hunk) {
      const lead = rows.slice(Math.max(0, index - context), index);
      hunk = { old: oldLine - lead.length, new: newLine - lead.length, rows: [...lead] };
    }
    if (hunk) hunk.rows.push([sign, text]);
    quiet = sign === ' ' ? quiet + 1 : 0;
    if (hunk && quiet > context * 2) close();
    if (sign !== '+') oldLine++;
    if (sign !== '-') newLine++;
  });
  close();
  return out.join('\n') + '\n';
}

function compare(a, b) {
  const replaced = [...a.map(t => ['-', t]), ...b.map(t => ['+', t])];
  if (a.length * b.length > MAX_CELLS) return replaced;
  const width = b.length + 1, common = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  const rows = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { rows.push([' ', a[i++]]); j++; }
    else if (i < a.length && (j === b.length || common[(i + 1) * width + j] >= common[i * width + j + 1])) rows.push(['-', a[i++]]);
    else rows.push(['+', b[j++]]);
  }
  return rows;
}
