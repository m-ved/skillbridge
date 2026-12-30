// Judge a recording. Pure functions, so that they can be tested without any agent.

const MANUAL = 'Manual use only';

/** The line or element in which a skill list introduces a skill, or null. */
export function listing(prompt, name) {
  const pattern = new RegExp(`^.*(?:<name>\\s*|[-*]\\s+\`?|name:\\s*)${name}(?![\\w-]).*$`, 'm');
  const match = prompt.match(pattern);
  // XML-like lists put the description on a later line.
  return match ? prompt.slice(match.index, match.index + match[0].length + (match[0].includes('<name>') ? 600 : 0)) : null;
}

/**
 * Does the agent keep a manual-only skill away from the model?
 *   hidden    the model does not see the skill
 *   guarded   it sees the skill together with our instruction not to start it
 *   exposed   it sees an ordinary skill: the protection is lost
 */
export function invocationPolicy(prompt, name) {
  const entry = listing(prompt, name);
  if (!entry) return 'hidden';
  return entry.slice(0, 700).includes(MANUAL) ? 'guarded' : 'exposed';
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
  return new RegExp(`skills/${name}/SKILL\\.md`).test(prompt) && prompt.includes('/' + name) ? 'as a path to read' : null;
}
