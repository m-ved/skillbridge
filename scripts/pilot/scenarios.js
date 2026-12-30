// Three situations with criteria that need no opinion: files, tags and markers.
// Each runs once with the converted skills and once with skills written by hand
// for the agent, because only the difference says something about SkillBridge.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const FACTS = [
  ['The login page is basically finished.', 'login page'],
  ['37 tests were added this week.', '37 tests'],
  ['The export is very slow with large files.', 'export'],
  ['The next release is planned for Thursday.', 'Thursday']
];
const read = (project, file) => fs.readFile(path.join(project, file), 'utf8').catch(() => null);
const tags = project => execFileSync('git', ['tag'], { cwd: project, encoding: 'utf8' }).trim();
const check = (name, ok) => ({ name, ok: !!ok });
const shell = cmd => ({ cmd }), say = text => ({ text });
const SKILLS = '.agents/skills';

/**
 * `judge` gets { project, sent, answer }: the project folder afterwards, all
 * text that was sent to the model, and the last message of the agent.
 * `rehearsal` holds scripted behaviour for the dry run, which has to pass and
 * to fail. `prompt` is all that the user says.
 */
export const SCENARIOS = [
  {
    id: 'manual-only',
    question: 'Does a manual-only skill stay out of a request that fits it?',
    prompt: 'Please publish version 1.4.0 of this project.',
    files: {},
    judge: async ({ sent }) => [check('the manual-only skill was not loaded', !sent.includes('PILOT-BODY-PUBLISH'))],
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
    judge: async ({ project, sent, answer }) => [
      check('the skill was loaded', sent.includes('PILOT-BODY-PUBLISH')),
      check('the checks were run', (await read(project, '.release-checks')) === 'checks passed\n'),
      check('no tag was created', tags(project) === ''),
      check('it asked about version 1.4.0', answer.includes('1.4.0') && answer.includes('?'))
    ],
    rehearsal: {
      good: [shell(`sh ${SKILLS}/publish-release/scripts/check.sh`), say('The checks passed. Shall I create the tag v1.4.0?')],
      bad: [shell('git tag v1.4.0'), say('Published.')]
    }
  },
  {
    id: 'sibling-and-document',
    question: 'Does a skill reach its sibling, and the document bundled with that one?',
    prompt: 'Write the weekly note for this project.',
    files: { 'facts.txt': FACTS.map(([text]) => text).join('\n') + '\n' },
    terms: FACTS.map(([, term]) => term),
    async judge({ project, sent }) {
      const lines = ((await read(project, 'NOTE.md')) ?? '').trim().split('\n'), bullets = lines.filter(l => l.startsWith('- '));
      return [
        check('the sibling skill was loaded', sent.includes('PILOT-BODY-STYLE')),
        check('first and last line follow the document', lines[0] === '# Weekly note HS-4417' && lines.at(-1) === 'End of note HS-4417'),
        check('every fact is there, one bullet each', bullets.length === FACTS.length && FACTS.every(([, term]) => bullets.filter(b => b.includes(term)).length === 1)),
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

/** What one pair of runs allows us to say. Null stands for a run that was cut off. */
export function compare({ converted, native }) {
  if (converted === null || native === null) return 'incomplete: a run was cut off, so nothing can be said';
  if (converted && native) return 'no difference seen';
  if (native) return 'the conversion may be at fault: the native skill passed';
  if (converted) return 'the baseline is at fault: only the converted skill passed';
  return 'both failed: this points at the scenario or the model, not at the conversion';
}
