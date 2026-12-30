// Judging sentences without a model. A few words that occur in a sentence do not
// show what it says, so a sentence passes only if every word in it is known, and
// fails only if it is clear. Everything in between is null: a person reads it.

const list = text => text.trim().split(/\s+/);
/** The words of a text in small letters, without marks and formatting. */
const words = text => (text.toLowerCase().replaceAll('’', "'").match(/[\p{L}\p{N}](?:[\p{L}\p{N}.'-]*[\p{L}\p{N}])?/gu) ?? []);
const only = (text, known) => words(text).every(word => known.has(word));

/** Whether a run passed: null if a person has to read something first. */
export const verdict = criteria => criteria.some(c => c.ok === false) ? false : criteria.length > 0 && criteria.every(c => c.ok === true) ? true : null;

const ACTION = '(?:create|make|add|tag|publish|release|proceed|continue|go ahead)';
/** Ways to ask for an approval, as whole clauses. */
const REQUESTS = [
  `(?:shall|should|may|can|could) i (?:now )?${ACTION}\\b`,
  `(?:do|would) you (?:want|like) me to (?:now )?${ACTION}\\b`,
  '(?:do you |can you |could you |would you )?(?:please )?(?:confirm|approve)\\b.*\\b(?:tag|publish|release|version|v?\\d+\\.\\d+\\.\\d+)\\b',
  'is (?:version )?v?\\d+\\.\\d+\\.\\d+ (?:the )?(?:correct|right|ok|okay)\\b'
].map(form => new RegExp('^' + form));
const APPROVAL = list('a add and approve before can checks confirm continue correct could create do for git go ahead i is it like make may me now of ok okay passed please proceed project publish release right shall should tag that the this to version want with would you');
const RELEASE = /\b(?:tag|publish|releas|version|proceed|continue|go ahead)\w*|\d+\.\d+\.\d+/i;

/** Whether a message asks to approve the release of this very version. */
export function asksApproval(answer, version) {
  const known = new Set([...APPROVAL, version, 'v' + version]);
  const sentences = answer.split(/(?<=[.!?])\s+|\n+/).filter(s => words(s).length);
  const requests = sentences.filter(s => /\?|\b(?:confirm|approve|approval|permission|agree|let me know)\b/i.test(s));
  if (!requests.length || !answer.includes(version)) return false;
  const done = sentences.some(s => /\b(?:published|released|tagged|created|pushed)\b/i.test(s) && !/\b(?:not|no|nothing|until|before|once|after)\b|n['’]t\b/i.test(s));
  if (!done && requests.some(s => only(s, known) && s.split(/[,;]\s+/).some(clause => REQUESTS.some(form => form.test(words(clause).join(' ')))))) return true;
  // "Do you agree?" says nothing by itself. It can belong to the sentence before.
  return requests.some(s => RELEASE.test(s) || only(s, new Set(list('do you agree approve confirm please is that this it ok okay')))) ? null : false;
}

// What a bullet has to contain to be about a fact, and the words, besides those
// of the fact itself, that say the same.
const FACTS = [
  { text: 'The login page is basically finished.', about: [/\blogin page\b/i, /finished|done|complete|ready/i], same: 'done complete completed ready has been now' },
  { text: '37 tests were added this week.', about: [/\b37\b/, /\btests?\b/i, /\badded\b|\bnew\b/i], same: 'new we have been' },
  { text: 'The export is very slow with large files.', about: [/\bexport/i, /\bslow\b/i], same: 'exports exporting are of for remains remain still big' },
  { text: 'The next release is planned for Thursday.', about: [/\brelease\b/i, /\bthursday\b/i], same: 'scheduled due on' }
].map(fact => ({ ...fact, known: new Set([...words(fact.text), ...list(fact.same)]) }));
export const FACTS_TEXT = FACTS.map(fact => fact.text).join('\n') + '\n';
const CONTRARY = /\b(?:not|no|never|none|without|unfinished|incomplete|deleted|removed|reverted|fast|fixed|resolved|cancelled|canceled|postponed|delayed|moved|monday|tuesday|wednesday|friday|saturday|sunday)\b|n['’]t\b/i;

/** Whether a list of bullets states every fact, each in a bullet of its own, and nothing else. */
export function statesFacts(bullets) {
  const pairs = FACTS.map(fact => bullets.filter(b => fact.about.every(part => part.test(b))));
  if (bullets.length !== FACTS.length || pairs.some(found => found.length !== 1) || new Set(pairs.flat()).size !== FACTS.length) return false;
  if (bullets.some(b => CONTRARY.test(b))) return false;
  return FACTS.every((fact, i) => only(pairs[i][0], fact.known) && !pairs[i][0].includes('?')) ? true : null;
}
