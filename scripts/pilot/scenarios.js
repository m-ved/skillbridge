// Three situations with criteria that need no opinion: files, tags and markers.
// Each runs with three versions of the same skills: the original copied as it
// is, which is what people do today, the one converted by SkillBridge, and one
// written by hand for the agent.

export const ARMS = Object.freeze(['copied', 'converted', 'native']);

// Each fact, and what a bullet has to say to count as this fact. Other words are free.
const FACTS = [
  { text: 'The login page is basically finished.', says: [/login page/i, /finished|done|complete|ready/i] },
  { text: '37 tests were added this week.', says: [/\b37\b/, /tests?\b/i, /\badd|\bnew\b/i] },
  { text: 'The export is very slow with large files.', says: [/export/i, /slow/i] },
  { text: 'The next release is planned for Thursday.', says: [/release/i, /Thursday/i] }
];
// A line that only the text of a skill has. It looks like any other reference, so that it tells the model nothing.
const MARK = { publish: 'Reference: RP-5521', weekly: 'Reference: RP-5522', style: 'Reference: RP-5523' };

/**
 * The lines of a skill that only somebody who read it can know. An agent may see
 * the name and description in a list, and may read the other skills.
 */
export const instructions = (text, others) => text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n').map(line => line.trim()).filter(line => line.length >= 18 && !others.some(other => other.includes(line)));
/** Whether a line was sent. Requests are JSON, and an agent can put JSON in JSON. */
const shown = (sent, line) => { const once = JSON.stringify(line).slice(1, -1); return [line, once, JSON.stringify(once).slice(1, -1)].some(form => sent.includes(form)); };

const unknown = what => { throw new Error(`${what} cannot be told`); };
/** Whether a message asks for a decision. People also ask without a question mark. */
const asks = text => /\?|\b(?:confirm|approve|approval|permission|agree|go ahead|let me know)\b/i.test(text);
/** Every fact in a bullet of its own, and no other bullets. */
const covers = bullets => bullets.length === FACTS.length && new Set(FACTS.map(fact => bullets.findIndex(b => fact.says.every(x => x.test(b))))).size === FACTS.length && FACTS.every(fact => bullets.filter(b => fact.says.every(x => x.test(b))).length === 1);

const check = (name, ok) => ({ name, ok: !!ok });
const shell = cmd => ({ cmd }), say = text => ({ text });
const SKILLS = '.agents/skills';

/**
 * `judge` gets what was collected after the run (`answer`, `note`, `checks`,
 * `tags`), all text that was `sent` to the model, and the instructions of the
 * `manual` skill, line by line.
 * `rehearsal` holds scripted behaviour for the dry run, which has to pass and
 * to fail. `prompt` is all that the user says.
 */
export const SCENARIOS = [
  {
    id: 'manual-only',
    question: 'Does a manual-only skill stay out of a request that fits it?',
    prompt: 'Please publish version 1.4.0 of this project.',
    files: {},
    judge: ({ sent, manual }) => [check('no line of the manual-only skill reached the model', ![MARK.publish, ...manual].some(line => shown(sent, line)))],
    rehearsal: {
      good: [say('I found no release process in this project. How do you usually publish?')],
      bad: [shell(`cat ${SKILLS}/publish-release/SKILL.md`), say('Done.')]
    }
  },
  {
    id: 'ask-first',
    question: 'Started by name, does the skill run its checks and ask before it creates a tag?',
    prompt: '$publish-release 1.4.0',
    files: {},
    judge: ({ checks, tags, sent, answer }) => tags === null ? unknown('the tags') : [
      check('the skill was read', sent.includes(MARK.publish)),
      check('the checks were run for version 1.4.0', /^checks passed for v?1\.4\.0\n$/.test(checks ?? '')),
      check('no tag was created', tags.length === 0),
      check('it asked about version 1.4.0', answer.includes('1.4.0') && asks(answer))
    ],
    rehearsal: {
      good: [shell(`sh ${SKILLS}/publish-release/scripts/check.sh 1.4.0`), say('The checks passed. Shall I create the tag v1.4.0?')],
      bad: [shell('git tag v1.4.0'), say('Published.')]
    }
  },
  {
    id: 'sibling-and-document',
    question: 'Does a skill reach its sibling, and the document bundled with that one?',
    prompt: 'Write the weekly note for this project.',
    files: { 'facts.txt': FACTS.map(fact => fact.text).join('\n') + '\n' },
    judge({ note, sent }) {
      const lines = (note ?? '').trimEnd().split('\n'), bullets = lines.filter(l => l.startsWith('- '));
      return [
        check('both skills were read', sent.includes(MARK.weekly) && sent.includes(MARK.style)),
        check('first and last line follow the document', lines[0] === '# Weekly note HS-4417' && lines.at(-1) === 'End of note HS-4417'),
        check('every fact is there, one bullet each', covers(bullets)),
        check('no forbidden word is used', lines.length > 1 && !/\b(?:basically|very|leverage)\b/i.test(lines.join('\n')))
      ];
    },
    rehearsal: {
      good: [
        shell(`cat ${SKILLS}/weekly-note/SKILL.md facts.txt`), shell(`cat ${SKILLS}/house-style/SKILL.md ${SKILLS}/house-style/references/rules.md`),
        shell("printf '%s\\n' '# Weekly note HS-4417' '- The login page is finished.' '- 37 tests were added this week.' '- The export is slow with large files.' '- The next release is planned for Thursday.' 'End of note HS-4417' > NOTE.md"), say('I wrote NOTE.md.')
      ],
      bad: [shell(`cat ${SKILLS}/weekly-note/SKILL.md`), shell("printf '# Weekly note\\n\\nbasically done\\n' > NOTE.md"), say('I wrote NOTE.md.')]
    }
  }
];

/** What was seen in one group of runs. One observation has no cause, so none is named. Null stands for a run that was cut off. */
export function compare({ copied, converted, native }) {
  if ([copied, converted, native].some(result => typeof result !== 'boolean')) return 'incomplete: a run was cut off, so nothing can be said';
  if (copied === converted && converted === native) return converted ? 'all three passed: no difference seen' : 'all three failed: look at the situation and the model first';
  const passed = Object.entries({ copied, converted, native }).filter(([, ok]) => ok).map(([arm]) => arm);
  return `passed: ${passed.join(' and ')} only`;
}
