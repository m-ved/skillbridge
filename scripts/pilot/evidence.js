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

/**
 * Read a file that an agent may have written, or null. This runs outside the
 * isolation, so a link must not lead it to a file that the agent could not read.
 */
export async function readInside(folder, file) {
  try {
    const place = await fs.realpath(path.join(folder, file));
    return place.startsWith(await fs.realpath(folder) + path.sep) ? await fs.readFile(place, 'utf8') : null;
  } catch { return null; }
}

/** A function that takes the places and secrets of this machine out of a text. */
export function cleaner({ base, secrets = [], home = os.homedir() }) {
  // The longest first, because one can be part of another.
  const names = [[base, '<run>'], [base.replace(/^\/private/, ''), '<run>'], [home, '<home>'], ...secrets.filter(Boolean).map(s => [s, '<removed>'])].sort((a, b) => b[0].length - a[0].length);
  return text => names.reduce((result, [from, to]) => result.replaceAll(from, to), text);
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
