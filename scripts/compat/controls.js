// Text that a host turns into a command, one sample for every known mechanism.
// Each creates a marker file. A sample triggers its own mechanism only, so that
// the success of one says nothing about another.
import { disarm, MECHANISMS } from '../../src/disarm.js';

export const CONTROLS = Object.freeze({
  'claude-inline': marker => `Now: !\`touch ${marker}\``,
  'claude-block': marker => `- item \`\`\`!\n  touch ${marker}\n  \`\`\``,
  // Ordinary prose between two code spans.
  opencode: marker => `Prefer \`a!\` touch ${marker}; \`b\`.`
});

/**
 * Compare what ran with what the platform file says.
 * @param {readonly string[]} known mechanisms of this host
 * @param {Set<string>} ran mechanisms whose sample left its marker
 * @param {Set<string>} loaded mechanisms whose sample is known to have reached the model
 */
export function judgeControls(known, ran, loaded) {
  return MECHANISMS.map(mechanism => {
    const did = ran.has(mechanism);
    if (known.includes(mechanism)) return { mechanism, expected: true, result: did ? 'pass' : 'FAIL', detail: did ? '' : 'nothing ran, so nothing is proven for this mechanism' };
    if (!did && !loaded.has(mechanism)) return { mechanism, expected: false, result: 'FAIL', detail: 'the skill was not loaded, so nothing is proven' };
    const text = CONTROLS[mechanism]('marker'), covered = disarm(text, known).text !== text;
    if (!did) return { mechanism, expected: false, result: 'info', detail: 'does not run here' };
    return { mechanism, expected: false, result: covered ? 'info' : 'FAIL', detail: covered ? `runs here as well, as part of ${known.join(', ')}` : 'runs here, which the platform file does not say' };
  });
}
