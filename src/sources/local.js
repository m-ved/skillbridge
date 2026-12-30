import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP = new Set(['.git', 'node_modules', '.DS_Store']);
const MAX_ENTRIES = 100_000;

/** @returns {Promise<import('./index.js').Tree>} */
export async function openLocal(input) {
  const absolute = path.resolve(input);
  const stat = await fs.lstat(absolute);
  if (stat.isSymbolicLink()) throw new Error('Source cannot be a symbolic link: ' + input);
  if (!stat.isDirectory() && path.basename(absolute) !== 'SKILL.md') throw new Error('Source must be a directory or a SKILL.md file: ' + input);
  const base = stat.isDirectory() ? absolute : path.dirname(absolute);

  const entries = new Map(), skipped = [];
  async function walk(dir, prefix) {
    for (const item of await fs.readdir(dir, { withFileTypes: true })) {
      const relative = prefix + item.name;
      if (SKIP.has(item.name)) {
        if (item.name === 'node_modules') skipped.push(relative);
        continue;
      }
      if (entries.size >= MAX_ENTRIES) throw new Error(`Source has more than ${MAX_ENTRIES} entries; point at a smaller folder`);
      if (item.isDirectory()) { await walk(path.join(dir, item.name), relative + '/'); continue; }
      const info = await fs.lstat(path.join(dir, item.name));
      const type = info.isSymbolicLink() ? 'symlink' : info.isFile() ? 'file' : 'other';
      entries.set(relative, { path: relative, type, bytes: info.size, executable: type === 'file' && !!(info.mode & 0o111) });
    }
  }
  await walk(base, '');

  return {
    provenance: { type: 'local' },
    root: '',
    hostPath: base,
    entries: sortEntries(entries),
    skipped: skipped.sort(),
    async read(relative) {
      // O_NOFOLLOW closes the gap between listing a file and opening it.
      const handle = await fs.open(path.join(base, ...relative.split('/')), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try { return await handle.readFile(); } finally { await handle.close(); }
    },
    async close() {}
  };
}

/** Byte order, not locale order, so reports are identical on every machine. */
export function sortEntries(entries) {
  return new Map([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
