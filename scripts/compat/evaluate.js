// Judge a recording. Pure functions, so that they can be tested without any agent.
import { MANUAL_PREFIX } from '../../src/ir.js';

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TAG = /<\/?(?:skills?|name|description)\b/;

/**
 * Every entry with which a skill list introduces a skill.
 *
 * `description` is the text that belongs to this entry beyond doubt, or null.
 * Lists of different kinds can be mixed, so an entry ends wherever anything
 * else could begin. Too short is safe: a guard that is cut off does not count.
 *
 * @returns {{ text: string, description: string | null }[]}
 */
export function listings(prompt, name) {
  const id = escape(name), entries = [];

  // - name: description        - name (path): description
  for (const [text, rest] of prompt.matchAll(new RegExp(`^[ \\t]*[-*][ \\t]+\`?${id}\`?(?![\\w-])(.*)$`, 'gm'))) {
    entries.push({ text, description: rest.split(TAG)[0].match(/^[ \t]*(?:\([^)]*\))?[ \t]*:(.*)$/)?.[1] ?? null });
  }

  // <skill> <name>name</name> <description>...</description> </skill>, in any order
  const edge = /<\/skills?>|<skills?(?=[\s>/])|<name>/g;
  for (const match of prompt.matchAll(new RegExp(`<name>\\s*${id}\\s*</name>`, 'g'))) {
    const last = [...prompt.slice(0, match.index).matchAll(edge)].at(-1), end = match.index + match[0].length;
    // Text before the name belongs to it only inside an open <skill>.
    const start = last?.[0] === '<skill' ? last.index : match.index;
    const text = prompt.slice(start, end) + prompt.slice(end).split(edge)[0];
    const found = [...text.matchAll(/<description>([\s\S]*?)<\/description>/g)];
    entries.push({ text, description: found.length === 1 && text.split('<description').length === 2 ? found[0][1] : null });
  }

  // <skill name="name" description="...">
  for (const [text] of prompt.matchAll(new RegExp(`<skill\\s(?=[^>]*\\bname=["']${id}["'])[^>]*>`, 'g'))) {
    entries.push({ text, description: text.match(/\bdescription=(["'])([\s\S]*?)\1/)?.[2] ?? null });
  }
  return entries;
}

/** The complete sentence that SkillBridge writes, where it writes it: at the start. */
function hasGuard(description) {
  const plain = text => text.replace(/\s+/g, ' ').trim();
  return description !== null && plain(description).startsWith(plain(MANUAL_PREFIX));
}

/**
 * Does the agent keep a manual-only skill away from the model?
 *   hidden    the model does not see the skill
 *   guarded   it sees the skill together with our instruction not to start it
 *   exposed   anything else, including a list that could not be read with certainty
 */
export function invocationPolicy(prompt, name) {
  const entries = listings(prompt, name);
  if (!entries.length) return 'hidden';
  return entries.every(entry => hasGuard(entry.description)) ? 'guarded' : 'exposed';
}

/**
 * @param {{ prompt: string, tools: Set<string> }[]} recordings one per variant
 * @returns {'all'|'some'|'none'} how many variants offer the tool
 */
export function availability(recordings, tool) {
  const count = recordings.filter(r => r.tools.has(tool)).length;
  return count === recordings.length ? 'all' : count ? 'some' : 'none';
}

/** Every tool name that a platform file lets SkillBridge write: with certainty, or as "usually". */
export function claimedNames(platform) {
  const claims = new Map();
  for (const { emit, usually } of Object.values(platform.tools)) {
    if (emit) claims.set(emit, 'always');
    else if (usually) claims.set(usually, 'usually');
  }
  return claims;
}

/** How a skill that the user started gets to the model. */
export function delivery(prompt, name, marker) {
  if (prompt.includes(marker)) return 'as text';
  // The skill list may contain the path as well, whether or not the skill was started.
  const rest = listings(prompt, name).reduce((text, entry) => text.replaceAll(entry.text, ''), prompt);
  const started = new RegExp(`(?<![\\w/.-])/${escape(name)}(?![\\w/-])`).test(rest);
  return started && rest.includes(`skills/${name}/SKILL.md`) ? 'as a path to read' : null;
}
