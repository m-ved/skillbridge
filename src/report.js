// Terminal output. Everything from a skill passes through `printable`, because
// a skill can contain escape sequences that rewrite what the user sees.
import { PLATFORMS, TARGETS } from './platforms/index.js';

export function printable(text, { multiline = false } = {}) {
  return String(text).replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e01ef}]/gu, c => (multiline && (c === '\n' || c === '\t') ? c : `\\u{${c.codePointAt(0).toString(16)}}`));
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function renderReport(report, { overview = false } = {}) {
  const out = [];
  const { source, summary } = report;
  if (source.type === 'github') out.push(`${source.repository} at ${source.commit}${source.pinned ? '' : ` (to repeat this exactly, use @${source.commit})`}`, '');
  for (const skill of report.skills) {
    out.push(`${skill.name}  [${skill.path}]`);
    out.push(`  written for   ${skill.detected.platform ? PLATFORMS[skill.detected.platform].label : 'several hosts'} (${skill.detected.evidence.slice(0, 3).join('; ')})`);
    if (skill.requires.length) out.push(`  uses          ${skill.requires.join(', ')}`);
    if (skill.dependsOn.length) out.push(`  other skills  ${skill.dependsOn.join(', ')}`);
    out.push(`  license       ${skill.license.id ?? 'not found'}${skill.license.source ? ` (${skill.license.source})` : ''}`);
    for (const d of skill.diagnostics) out.push(line(d));
    if (overview) out.push(...renderOverview(skill));
    else for (const o of skill.outputs) {
      out.push(`  -> ${o.target}: ${o.status === 'ready' ? 'ready' : 'needs review'}`);
      for (const c of o.changes) out.push(`     changed  ${describeChange(c)}`);
      for (const d of o.diagnostics) out.push(line(d, '     '));
    }
    out.push('');
  }
  for (const f of report.failures) out.push(`failed  ${f.path}: ${f.error}`);
  if (report.failures.length) out.push('');
  out.push(`${plural(summary.skills, 'skill')}; ${plural(summary.ready + summary.review, 'conversion')}: ${summary.ready} ready, ${summary.review} to review${summary.failed ? `; ${plural(summary.failed, 'skill')} failed` : ''}`);
  out.push('"Ready" means no known problem was found. Nothing was run in the target agent.');
  return out.map(row => printable(row)).join('\n');
}

/** One line per target, then each distinct finding once with the targets it applies to. */
function renderOverview(skill) {
  const findings = new Map();
  for (const o of skill.outputs) {
    for (const d of o.diagnostics) {
      const message = d.message.replaceAll(PLATFORMS[o.target].label, 'the target').replace(/(^|[.!?] )the target/g, '$1The target');
      const key = d.code + message;
      const entry = findings.get(key) ?? { ...d, message, targets: [] };
      entry.targets.push(o.target);
      findings.set(key, entry);
    }
  }
  const by = status => skill.outputs.filter(o => o.status === status).map(o => o.target).join(', ') || 'none';
  const scope = targets => {
    const others = skill.outputs.map(o => o.target).filter(t => !targets.includes(t));
    if (!others.length) return '';
    return others.length < targets.length ? `[all but ${others.join(', ')}] ` : `[${targets.join(', ')}] `;
  };
  return [
    ...[...findings.values()].map(d => line({ ...d, message: scope(d.targets) + d.message })),
    `  ready         ${by('ready')}`,
    `  to review     ${by('review')}`
  ];
}

function line({ severity, code, message, locations = [] }, indent = '  ') {
  const shown = locations.slice(0, 4).join(', ') + (locations.length > 4 ? `, and ${locations.length - 4} more` : '');
  return `${indent}${severity === 'warning' ? 'warning ' : 'info    '} ${code}: ${message}${shown ? ` (${shown})` : ''}`;
}

function describeChange(c) {
  if (c.type === 'tool-renamed') return `${c.from} -> ${c.to}${c.count > 1 ? ` (${c.count} times)` : ''}`;
  if (c.type === 'command-disarmed') return `text that would run while loading, kept as text (${c.count} times)`;
  if (c.type === 'license-added') return `license copied from ${c.detail}`;
  if (c.type === 'invocation-policy') return `manual-only setting written to ${c.detail}`;
  return `manual-only guard added to the ${c.detail}`;
}

export function renderTargets() {
  const width = Math.max(...TARGETS.map(t => t.length));
  return TARGETS.map(id => {
    const p = PLATFORMS[id];
    return `${id.padEnd(width)}  ${p.label}\n${' '.repeat(width)}  project ${p.skillDirs.project}, user ${p.skillDirs.user}`;
  }).join('\n');
}
