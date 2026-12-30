// Judge a recording. Pure functions, so that they can be tested without any agent.

const MANUAL = 'Manual use only';

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every entry with which a skill list introduces a skill, cut exactly at its own
 * borders. A window of fixed size would include the next skill, and a guard
 * found there says nothing about this one.
 * @returns {string[]}
 */
export function listings(prompt, name) {
  const id = escape(name), entries = [];
  // "- name: description", one per line
  for (const [line] of prompt.matchAll(new RegExp(`^[ \\t]*[-*][ \\t]+\`?${id}(?![\\w-]).*$`, 'gm'))) entries.push(line);
  // <skill><name>name</name>...</skill>, with the parts in any order
  for (const match of prompt.matchAll(new RegExp(`<name>\\s*${id}\\s*</name>`, 'g'))) {
    const before = prompt.slice(0, match.index), after = match.index + match[0].length;
    const opened = before.lastIndexOf('<skill'), start = opened > before.lastIndexOf('</skill') ? opened : match.index;
    const end = prompt.slice(after).search(/<\/skill\b|<skill\b|<name>/);
    entries.push(prompt.slice(start, end < 0 ? undefined : after + end));
  }
  // <skill name="name" ...>
  for (const [tag] of prompt.matchAll(new RegExp(`<skill\\b(?=[^>]*\\bname="${id}")[^>]*/>|<skill\\b(?=[^>]*\\bname="${id}")[^>]*>[\\s\\S]*?(?:</skill>|(?=<skill\\b)|$)`, 'g'))) entries.push(tag);
  return entries;
}

/**
 * Does the agent keep a manual-only skill away from the model?
 *   hidden    the model does not see the skill
 *   guarded   it sees the skill together with our instruction not to start it
 *   exposed   it sees an ordinary skill: the protection is lost
 */
export function invocationPolicy(prompt, name) {
  const entries = listings(prompt, name);
  if (!entries.length) return 'hidden';
  return entries.every(entry => entry.includes(MANUAL)) ? 'guarded' : 'exposed';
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
  const rest = listings(prompt, name).reduce((text, entry) => text.replaceAll(entry, ''), prompt);
  return new RegExp(`skills/${name}/SKILL\\.md`).test(rest) && prompt.includes('/' + name) ? 'as a path to read' : null;
}
