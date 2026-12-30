// The part of node:path that the compiler uses. Paths in a repository are always POSIX paths.
function normalize(value) {
  const absolute = value.startsWith('/'), parts = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.length && parts.at(-1) !== '..') parts.pop();
    else if (!absolute) parts.push('..');
  }
  const body = parts.join('/');
  if (!body) return absolute ? '/' : value.endsWith('/') && value ? './' : '.';
  return (absolute ? '/' : '') + body + (value.endsWith('/') ? '/' : '');
}
const join = (...parts) => normalize(parts.filter(Boolean).join('/') || '.');
const trimmed = value => value.length > 1 ? value.replace(/\/+$/, '') || '/' : value;
function basename(value, extension) {
  const text = trimmed(value), name = text === '/' ? '' : text.slice(text.lastIndexOf('/') + 1);
  return extension && name !== extension && name.endsWith(extension) ? name.slice(0, -extension.length) : name;
}
function dirname(value) {
  // As in Node.js, also for its answer to several slashes at the start.
  const text = value.replace(/\/+$/, ''), at = text.lastIndexOf('/');
  if (at <= 0) return value.startsWith('/') ? '/' : '.';
  return at === 1 && value.startsWith('/') ? '//' : text.slice(0, at);
}
function extname(value) {
  const name = basename(value), at = name.lastIndexOf('.');
  return at <= 0 || name === '..' ? '' : name.slice(at);
}
function resolve(...parts) {
  let full = '';
  for (const part of parts) full = part.startsWith('/') ? part : `${full}/${part}`;
  const result = normalize('/' + full);
  return result.length > 1 ? result.replace(/\/$/, '') : result;
}

const posix = { sep: '/', delimiter: ':', normalize, join, basename, dirname, extname, resolve };
posix.posix = posix;
export default posix;
