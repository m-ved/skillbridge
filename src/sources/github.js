import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { sortEntries } from './local.js';

const run = promisify(execFile);
const FETCH_TIMEOUT = 120_000;
const MAX_LISTING = 64 * 1024 * 1024;
// From `git rev-parse --local-env-vars`: each would point git at another repository.
const REPOSITORY_VARIABLES = ['GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_CONFIG', 'GIT_DIR', 'GIT_GRAFT_FILE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_NAMESPACE', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX', 'GIT_REPLACE_REF_BASE', 'GIT_SHALLOW_FILE', 'GIT_WORK_TREE'];

const SLUG = /^(?:github:)?([A-Za-z0-9][A-Za-z0-9-]*)\/([\w.-]+?)(?:\.git)?(\/[^@]*)?(?:@(.+))?$/;
const URL_PATH = /^\/([A-Za-z0-9][A-Za-z0-9-]*)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(\/.*)?)?\/?$/;

/** @returns {{ owner: string, repo: string, ref: string | null, path: string } | null} */
export function parseGitHubSource(input) {
  let owner, repo, ref, sub;
  if (/^https:\/\//i.test(input)) {
    const url = new URL(input);
    if (url.hostname !== 'github.com' || url.username || url.password || url.port) return null;
    const match = decodeURIComponent(url.pathname).match(URL_PATH);
    if (!match) return null;
    [, owner, repo, ref, sub] = match;
  } else {
    const match = input.match(SLUG);
    if (!match) return null;
    [, owner, repo, sub, ref] = match;
  }
  if (repo === '.' || repo === '..') return null;
  // A ref that starts with a dash would be read by git as an option.
  if (ref !== undefined && (!/^[\w][\w./-]*$/.test(ref) || ref.includes('..'))) throw new Error('Unsupported Git ref: ' + ref);
  const folder = (sub ?? '').replace(/^\/+|\/+$/g, '').replace(/(?:^|\/)SKILL\.md$/, '');
  if (folder.split('/').some(part => part === '..' || part === '.')) throw new Error('Repository path cannot contain . or ..');
  return { owner, repo, ref: ref ?? null, path: folder };
}

/**
 * Fetch one commit into a temporary bare repository and read blobs from its
 * object database. Nothing is ever checked out, so repository symlinks, clean
 * and smudge filters, submodules and odd file names cannot affect this machine.
 *
 * @param {{ url?: string, protocol?: string }} options overrides used by the tests
 * @returns {Promise<import('./index.js').Tree>}
 */
export async function openGitHub(source, { url = `https://github.com/${source.owner}/${source.repo}.git`, protocol = 'https' } = {}) {
  const store = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-git-'));
  const flags = ['-c', 'core.hooksPath=/dev/null', '-c', 'protocol.allow=never', '-c', `protocol.${protocol}.allow=always`, '-c', 'credential.interactive=never', '-C', store];
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_LFS_SKIP_SMUDGE: '1' };
  for (const key of REPOSITORY_VARIABLES) delete env[key];
  const git = (...args) => run('git', [...flags, ...args], { env, encoding: 'buffer', maxBuffer: MAX_LISTING, timeout: FETCH_TIMEOUT });
  const close = () => fs.rm(store, { recursive: true, force: true });

  try {
    await git('init', '--quiet', '--bare');
    await git('fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', '--no-write-commit-graph', url, source.ref ?? 'HEAD').catch(error => {
      if (error.code === 'ENOENT') throw new Error('git is required to read GitHub sources');
      if (error.killed) throw new Error(`Timed out fetching ${source.owner}/${source.repo}`);
      const reason = String(error.stderr ?? '').trim().split('\n').pop();
      throw new Error(`Could not fetch ${source.owner}/${source.repo}${source.ref ? '@' + source.ref : ''}: ${reason}`);
    });
    const commit = (await git('rev-parse', '--verify', 'FETCH_HEAD^{commit}')).stdout.toString().trim();
    const listing = (await git('ls-tree', '-r', '-z', '--long', commit)).stdout.toString('utf8');

    const entries = new Map(), objects = new Map();
    for (const record of listing.split('\0')) {
      const match = record.match(/^(\d{6}) (\w+) ([0-9a-f]+) +(\d+|-)\t([\s\S]+)$/);
      if (!match) continue;
      const [, mode, , object, size, file] = match;
      const type = mode === '120000' ? 'symlink' : mode.startsWith('100') ? 'file' : 'other';
      entries.set(file, { path: file, type, bytes: size === '-' ? 0 : Number(size), executable: mode === '100755' });
      objects.set(file, object);
    }
    if (source.path && ![...entries.keys()].some(file => file.startsWith(source.path + '/'))) throw new Error(`No folder "${source.path}" in ${source.owner}/${source.repo}`);

    let reader = null;
    return {
      provenance: {
        type: 'github', repository: `${source.owner}/${source.repo}`, commit, path: source.path || '.',
        requestedRef: source.ref, pinned: source.ref === commit
      },
      root: source.path,
      hostPath: '',
      entries: sortEntries(entries),
      skipped: [],
      read: file => (reader ??= openObjects([...flags, 'cat-file', '--batch'], env)).read(objects.get(file)),
      async close() { await reader?.close(); await close(); }
    };
  } catch (error) { await close(); throw error; }
}

/**
 * Read objects through a single `git cat-file --batch`. One process per file
 * took 20 seconds for a repository with 700 files.
 */
function openObjects(args, env) {
  const child = spawn('git', args, { env, stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = [];
  let chunks = [], held = 0, needed = 0, size = null;
  const fail = error => { while (waiting.length) waiting.shift().reject(error); };
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.on('close', () => fail(new Error('git stopped while reading the fetched commit')));
  child.stdout.on('data', chunk => {
    chunks.push(chunk);
    held += chunk.length;
    // Joining on every chunk of a large file would be quadratic.
    if (held < needed) return;
    let buffer = Buffer.concat(chunks);
    while (waiting.length) {
      if (size === null) {
        const end = buffer.indexOf(10);
        if (end === -1) break;
        const header = buffer.toString('latin1', 0, end).match(/^[0-9a-f]+ blob (\d+)$/);
        buffer = buffer.subarray(end + 1);
        if (!header) { waiting.shift().reject(new Error('Could not read an object from the fetched commit')); continue; }
        size = Number(header[1]);
      }
      if (buffer.length < size + 1) break;
      waiting.shift().resolve(Buffer.from(buffer.subarray(0, size)));
      buffer = buffer.subarray(size + 1);
      size = null;
    }
    chunks = [buffer];
    held = buffer.length;
    needed = size === null ? 0 : size + 1;
  });
  return {
    read: object => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); child.stdin.write(object + '\n'); }),
    close: () => new Promise(resolve => { if (child.exitCode !== null || child.pid === undefined) resolve(); else { child.once('close', resolve); child.stdin.end(); } })
  };
}
