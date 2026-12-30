import fs from 'node:fs/promises';
import { openGitHub, parseGitHubSource } from './github.js';
import { openLocal } from './local.js';

/**
 * A read-only view of a source, the same for a local folder and a Git commit.
 *
 * @typedef {{ path: string, type: 'file'|'symlink'|'other', bytes: number, executable: boolean }} Entry
 * @typedef {{
 *   provenance: { type: string, [key: string]: unknown },
 *   root: string,               directory inside the tree that the user asked for, '' for all of it
 *   hostPath: string,           real path, used only to recognise folders such as .claude/skills
 *   entries: Map<string, Entry>,
 *   skipped: string[],          directories left out on purpose
 *   read(path: string): Promise<Buffer>,
 *   close(): Promise<void>
 * }} Tree
 */

/** A path that exists wins, so a local folder is never mistaken for owner/repo. @returns {Promise<Tree>} */
export async function openSource(input, options = {}) {
  const exists = await fs.lstat(input).then(() => true, () => false);
  if (exists) return openLocal(input);
  const remote = parseGitHubSource(input);
  if (!remote) throw new Error(`Source not found: ${input}\nUse a local path, owner/repo[/path][@ref], or a https://github.com/ URL.`);
  return openGitHub(remote, options);
}
