// Reads one commit of a public repository over HTTP, as the same kind of tree
// that src/sources/github.js makes with Git. Nothing here interprets a file.
import { isCredentialFile } from '../compiler/analysis/security.js';
import { discover } from '../compiler/ir.js';
import { sortEntries } from '../compiler/sources/local.js';
import { LIMITS, megabytes, Problem } from './limits.js';

const API = 'https://api.github.com', RAW = 'https://raw.githubusercontent.com';
const encode = path => path.split('/').map(encodeURIComponent).join('/');
const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');

/** Read a body, and stop as soon as it is larger than agreed, whatever its header said. */
async function readBody(response, most, tooLarge) {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > most) { await reader.cancel().catch(() => {}); throw tooLarge(); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

/** GitHub names a file by the hash of its content, so a wrong or shortened answer is noticed. */
async function isObject(data, name) {
  const algorithm = { 40: 'SHA-1', 64: 'SHA-256' }[name.length];
  if (!algorithm || !globalThis.crypto?.subtle) return true;
  const head = new TextEncoder().encode(`blob ${data.length}\0`), all = new Uint8Array(head.length + data.length);
  all.set(head);
  all.set(data, head.length);
  return hex(await globalThis.crypto.subtle.digest(algorithm, all)) === name;
}

/**
 * @param {{ owner: string, repo: string, ref: string | null, path: string }} source from parseGitHubSource
 * @param {{ fetch?: typeof fetch, limits?: typeof LIMITS, onProgress?: (p: object) => void }} options
 * @returns {Promise<import('../../src/sources/index.js').Tree>}
 */
export async function openRepository(source, { fetch = globalThis.fetch, limits = LIMITS, onProgress = () => {} } = {}) {
  const { owner, repo, ref, path: root } = source, name = `${owner}/${repo}`;
  // Ends everything that is under way as soon as one part has failed for good.
  const ending = new AbortController();

  async function request(url, { headers, most, tooLarge }) {
    for (let attempt = 0; ; attempt++) {
      let response, body;
      try {
        response = await fetch(url, { headers, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([ending.signal, AbortSignal.timeout(limits.requestMs)]) });
        body = await readBody(response, most, tooLarge);
      } catch (error) {
        if (error instanceof Problem) throw error;
        if (attempt < 1 && !ending.signal.aborted) continue;
        throw error.name === 'TimeoutError' ? new Problem('slow', `GitHub did not answer within ${limits.requestMs / 1000} seconds.`) : new Problem('network', 'GitHub could not be reached.');
      }
      if (response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
        const reset = Number(response.headers.get('x-ratelimit-reset')), wait = Number(response.headers.get('retry-after'));
        throw new Problem('rate-limit', 'GitHub allows only a limited number of requests an hour without an account.', { resetAt: reset > 0 ? reset * 1000 : wait > 0 ? Date.now() + wait * 1000 : null });
      }
      if (response.status >= 500 && attempt < 1) continue;
      return { status: response.status, body };
    }
  }
  const huge = () => new Problem('incomplete', `${name} is too large to be listed completely.`);
  const failed = (status, what) => new Problem('network', `GitHub answered with status ${status} ${what}.`);

  onProgress({ stage: 'commit' });
  const found = await request(`${API}/repos/${owner}/${repo}/commits/${encode(ref ?? 'HEAD')}`, { headers: { accept: 'application/vnd.github.sha' }, most: 1_000_000, tooLarge: huge });
  if (found.status === 404) throw new Problem('not-found', `${name} was not found.`, { name });
  if (found.status === 422) throw new Problem('no-ref', `${name} has no branch, tag or commit "${ref}".`, { name, ref });
  if (found.status === 409) throw new Problem('no-skills', `${name} is empty.`, { name });
  if (found.status !== 200) throw failed(found.status, `for ${name}`);
  const commit = new TextDecoder().decode(found.body).trim();
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) throw new Problem('network', 'GitHub gave an answer that makes no sense.');

  onProgress({ stage: 'listing' });
  const listed = await request(`${API}/repos/${owner}/${repo}/git/trees/${commit}?recursive=1`, { headers: { accept: 'application/vnd.github+json' }, most: limits.listingBytes, tooLarge: huge });
  if (listed.status !== 200) throw failed(listed.status, 'for the list of files');
  let listing;
  try { listing = JSON.parse(new TextDecoder().decode(listed.body)); } catch { throw new Problem('network', 'GitHub gave a list of files that cannot be read.'); }
  // A part of the list would give a result that looks complete and is not.
  if (listing.truncated !== false || !Array.isArray(listing.tree) || listing.tree.length > limits.listed) throw huge();

  const entries = new Map(), objects = new Map();
  for (const { path, mode, type, size, sha } of listing.tree) {
    if (type === 'tree') continue;
    if (typeof path !== 'string' || typeof mode !== 'string' || !/^[0-9a-f]{40,64}$/.test(sha)) throw new Problem('network', 'GitHub gave a list of files that makes no sense.');
    entries.set(path, { path, type: mode === '120000' ? 'symlink' : mode.startsWith('100') ? 'file' : 'other', bytes: Number.isSafeInteger(size) && size >= 0 ? size : 0, executable: mode === '100755' });
    objects.set(path, sha);
  }
  if (root && ![...entries.keys()].some(file => file.startsWith(root + '/'))) throw new Problem('no-folder', `No folder "${root}" in ${name}`, { name, commit, folder: root });

  const cache = new Map();
  let files = 0, bytes = 0, done = 0, doneBytes = 0, planned = 0, plannedBytes = 0;
  async function load(path) {
    const entry = entries.get(path), { bytes: size } = entry;
    if (tree.failure) throw tree.failure;
    if (++files > limits.files || (bytes += size) > limits.bytes) throw new Problem('too-large', `More than ${limits.files} files or ${megabytes(limits.bytes)} would be needed.`, { name, commit, folders: [] });
    const wrong = () => new Problem('changed', `GitHub sent something else than the listed content of ${path}.`, { path });
    const { status, body } = await request(`${RAW}/${owner}/${repo}/${commit}/${encode(path)}`, { most: size, tooLarge: wrong });
    if (status !== 200) throw failed(status, `for ${path}`);
    if (body.length !== size || !await isObject(body, objects.get(path))) throw wrong();
    done++;
    doneBytes += size;
    onProgress({ stage: 'files', done, total: Math.max(planned, done), bytes: doneBytes, totalBytes: Math.max(plannedBytes, doneBytes) });
    return Buffer.from(body);
  }
  const tree = {
    provenance: { type: 'github', repository: name, commit, path: root || '.', requestedRef: ref, pinned: ref === commit },
    root, hostPath: '', entries: sortEntries(entries), skipped: [], failure: null,
    read(path) {
      // The compiler can do without a license or a manifest. The page must know that one could not be read.
      if (!cache.has(path)) cache.set(path, load(path).catch(error => { tree.failure ??= error; ending.abort(); throw tree.failure; }));
      return cache.get(path);
    },
    async close() {}
  };

  // The compiler reads one file after the other. Getting them first, several at a time, is much faster.
  const folders = discover(tree), prefixes = folders.map(dir => dir ? dir + '/' : '');
  if (!folders.length) throw new Problem('no-skills', `There is no SKILL.md in ${root ? `the folder "${root}" of ` : ''}${name}.`, { name });
  const all = [...tree.entries.values()].filter(e => e.type === 'file'), size = list => list.reduce((sum, e) => sum + e.bytes, 0);
  const wanted = all.filter(e => !isCredentialFile(e.path) && prefixes.some(prefix => e.path.startsWith(prefix)));
  if (wanted.length > limits.files || size(wanted) > limits.bytes) {
    const parents = new Set(folders.flatMap(dir => [dir, dir.split('/').slice(0, -1).join('/')]).filter(dir => dir && dir !== root));
    const fits = [...parents].map(folder => ({ folder, skills: folders.filter(d => d === folder || d.startsWith(folder + '/')).length, files: wanted.filter(e => e.path.startsWith(folder + '/')) }))
      .filter(c => c.files.length <= limits.files && size(c.files) <= limits.bytes).sort((a, b) => b.skills - a.skills || (a.folder < b.folder ? -1 : 1));
    throw new Problem('too-large', `The skills in this repository total ${wanted.length.toLocaleString('en')} files (${megabytes(size(wanted))}). The limit in the browser is ${limits.files.toLocaleString('en')} files or ${megabytes(limits.bytes)}.`, { name, commit, total: fits.length, folders: fits.slice(0, 60).map(({ folder, skills }) => ({ folder, skills })) });
  }
  planned = wanted.length;
  plannedBytes = size(wanted);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limits.parallel, wanted.length) }, async () => { while (next < wanted.length && !tree.failure) await tree.read(wanted[next++].path); }));
  return tree;
}
