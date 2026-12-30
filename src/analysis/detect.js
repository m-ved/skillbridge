// Work out which host a skill was written for, from evidence that can be shown to the user.
import { PLATFORMS } from '../platforms/index.js';

const WEIGHT = { dir: 10, manifest: 5, field: 4, pattern: 4 };
const THRESHOLD = 4;

/**
 * @param {{ location: string, manifests: string[], attributes: object, body: string }} input
 *   `location` is the path of the skill folder; `manifests` the plugin manifests that apply to it.
 * @returns {{ platform: string | null, candidates: string[], evidence: string[] }}
 *   `platform` is 'universal' when nothing host-specific was found and null when the evidence conflicts.
 */
export function detectPlatform({ location, manifests, attributes, body }) {
  const scores = new Map();
  const add = (id, weight, evidence) => {
    const entry = scores.get(id) ?? { score: 0, evidence: [] };
    entry.score += weight;
    entry.evidence.push(evidence);
    scores.set(id, entry);
  };

  // Only "<host folder>/skills/" counts. A checkout that merely lives somewhere
  // under ~/.claude says nothing about the skill. The innermost match wins.
  const folders = [...location.replaceAll('\\', '/').matchAll(/(?:^|\/)(\.[a-z]+)\/skills(?=\/|$)/g)].map(m => m[1]);
  const platforms = Object.values(PLATFORMS).filter(p => p.id !== 'universal');
  const home = platforms.find(p => p.signals.dir === folders.at(-1));
  if (home) add(home.id, WEIGHT.dir, `located in ${home.signals.dir}/skills`);

  // A repository that ships manifests for several hosts is not evidence for any of them.
  const owners = platforms.filter(p => p.signals.manifest && manifests.includes(p.signals.manifest));
  if (owners.length === 1) add(owners[0].id, WEIGHT.manifest, `plugin manifest ${owners[0].signals.manifest}`);

  for (const { id, signals } of platforms) {
    for (const field of signals.fields) if (Object.hasOwn(attributes, field)) add(id, WEIGHT.field, `frontmatter field ${field}`);
    for (const pattern of signals.patterns) {
      const match = body.match(pattern);
      if (match) add(id, WEIGHT.pattern, `uses ${match[0].trim().slice(0, 40)}`);
    }
  }

  const ranked = [...scores].filter(([, s]) => s.score >= THRESHOLD).sort((a, b) => b[1].score - a[1].score);
  if (!ranked.length) return { platform: 'universal', candidates: [], evidence: ['no host-specific constructs found'] };
  const [[top, best], second] = ranked;
  if (second && best.score < 2 * second[1].score) {
    return { platform: null, candidates: ranked.map(([id]) => id), evidence: ranked.flatMap(([id, s]) => s.evidence.map(e => `${id}: ${e}`)) };
  }
  return { platform: top, candidates: [top], evidence: best.evidence };
}
