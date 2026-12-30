/**
 * Look up line numbers in one text. Counting from the start for every match is
 * quadratic, which a hostile file can turn into minutes; this is a binary search.
 * @returns {(offset: number) => number}
 */
export function lineIndex(text, firstLine = 1) {
  const breaks = [];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) breaks.push(i);
  return offset => {
    let low = 0, high = breaks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (breaks[middle] < offset) low = middle + 1; else high = middle;
    }
    return firstLine + low;
  };
}
