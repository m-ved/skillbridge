// What is kept of a run, so that a surprising result can be examined without
// paying again. Only what the synthetic project and the agent produced: no
// headers, no variables, no instructions of the agent, no paths of this machine.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const LONGEST = 4_000;
const shorten = text => text.length > LONGEST ? `${text.slice(0, LONGEST)}… (${text.length} characters)` : text;
const plain = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(part => part?.text ?? '').join('') : JSON.stringify(value ?? '');

const LARGEST = 1_000_000;

/**
 * Read a file that an agent may have written, or null. `folder` is the real
 * path from before the agent started: if the agent has replaced the folder
 * itself with a link, everything in it is outside.
 */
export async function readInside(folder, file) {
  try {
    const place = await fs.realpath(path.join(folder, file)), info = await fs.stat(place);
    return place.startsWith(folder + path.sep) && info.isFile() && info.size <= LARGEST ? await fs.readFile(place, 'utf8') : null;
  } catch { return null; }
}

/** The tags of a repository, or null if they cannot be told. Read from files, because Git could be told by the project to run something. */
export async function tags(project) {
  const git = path.join(project, '.git'), refs = path.join(git, 'refs/tags'), absent = place => fs.lstat(place).then(() => false, error => error.code === 'ENOENT');
  // A repository that is gone, was replaced, or keeps its tags in another way must not look like one without tags.
  if (await readInside(project, '.git/HEAD') === null || !await absent(path.join(git, 'reftable'))) return null;
  // Absent means that there are none. Anything else that cannot be read means that nobody knows.
  const list = await absent(path.join(git, 'packed-refs')) ? '' : await readInside(project, '.git/packed-refs');
  const loose = await absent(refs) ? [] : await fs.realpath(refs).then(place => place === refs ? fs.readdir(refs, { recursive: true, withFileTypes: true }) : null).catch(() => null);
  if (list === null || loose === null) return null;
  const packed = [...list.matchAll(/^[0-9a-f]+ refs\/tags\/(.+)$/gm)].map(m => m[1]);
  return [...new Set([...loose.filter(e => !e.isDirectory()).map(e => path.relative(refs, path.join(e.parentPath, e.name)).replaceAll('\\', '/')), ...packed])].sort();
}

/**
 * Everything that is looked at after a run. The pilot starts this file once more
 * under the rules of the agent, so that the system refuses what the agent could
 * not read, whatever it left behind. For that, it must not import other files.
 */
export async function collect(base) {
  const project = path.join(base, 'project');
  return { answer: await readInside(base, 'answer.txt') ?? '', note: await readInside(project, 'NOTE.md'), checks: await readInside(project, '.release-checks'), tags: await tags(project) };
}

/** A variable with a value, or a key in one of the common forms. An agent can read the variables of other programs. */
export const CREDENTIAL = /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)[A-Z0-9_]*=[^\s"'\\$<]{8,}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[opsu]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bAKIA[A-Z0-9]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/gi;
// Removed as a whole and first, or a variable that holds one would lose only its beginning.
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi;

const REMOVED = '<removed: looks like a credential>';

/** A function that takes the places and secrets of this machine out of a text. */
export function cleaner({ base, secrets = [], home = os.homedir() }) {
  // The longest first, because one can be part of another.
  const names = [[base, '<run>'], [base.replace(/^\/private/, ''), '<run>'], [home, '<home>'], ...secrets.filter(Boolean).map(s => [s, '<removed>'])].sort((a, b) => b[0].length - a[0].length);
  return text => names.reduce((result, [from, to]) => result.replaceAll(from, to), text).replace(PRIVATE_KEY, REMOVED).replace(CREDENTIAL, REMOVED);
}

/** What the agent said and did, in order. Every request repeats the ones before, so each step is taken once. */
export function steps(sent) {
  const seen = new Set(), found = [];
  for (const text of sent) {
    for (const item of [JSON.parse(text).input ?? []].flat()) {
      const step = item?.type === 'function_call' || item?.type === 'custom_tool_call' ? { tool: item.name, input: plain(item.arguments ?? item.input) }
        : item?.type === 'function_call_output' || item?.type === 'custom_tool_call_output' ? { output: plain(item.output) }
        : item?.role === 'assistant' ? { says: plain(item.content) } : null;
      const id = step && JSON.stringify([item.call_id ?? item.id ?? null, step]);
      if (!step || seen.has(id)) continue;
      seen.add(id);
      found.push(Object.fromEntries(Object.entries(step).map(([k, v]) => [k, shorten(v)])));
    }
  }
  return found;
}

/** One value for the content of a folder, to show which skills a run used. */
export async function digest(folder) {
  const hash = createHash('sha256');
  const files = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => path.relative(folder, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
  for (const file of files) hash.update(file + '\0').update(await fs.readFile(path.join(folder, file))).update('\0');
  return hash.digest('hex');
}

/** Clean every text in a record, however deep it is. */
export const cleaned = (value, clean) => typeof value === 'string' ? clean(value) : Array.isArray(value) ? value.map(v => cleaned(v, clean)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleaned(v, clean)])) : value;
