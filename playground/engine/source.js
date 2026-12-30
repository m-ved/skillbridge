// Takes the place of src/sources/index.js in the browser: the page has read the
// repository already, and hands over the finished tree.
export async function openSource(input, { tree } = {}) {
  if (!tree) throw new Error('No source was given');
  return tree;
}
