// IR + target -> the files of one exported skill, and an account of what changed.
import { parse } from 'yaml';
import { CAPABILITIES } from './capabilities.js';
import { checkMetadata, isPlainObject, LIMITS, printSkill } from './format.js';
import { diagnostic, list, sha256 } from './ir.js';
import { PLATFORMS } from './platforms/index.js';

const MANUAL_PREFIX = 'Manual use only: run this skill only when the user explicitly asks for it by name. ';

/**
 * @param {import('./ir.js').Skill} skill
 * @param {string} targetId
 * @param {{ included: Set<string> }} context names of the skills exported together
 */
export function emit(skill, targetId, { included }) {
  const target = PLATFORMS[targetId];
  const files = skill.files.filter(f => f.path !== 'SKILL.md').map(f => ({ ...f, origin: 'copied' }));
  const changes = [], diagnostics = [], notes = [];

  const native = skill.source.platform === targetId;
  let text = skill.text;
  if (!native || (targetId === 'universal' && checkMetadata(skill.attributes, { folderName: skill.name }).length)) {
    const body = rewriteTools(skill, target, { changes, diagnostics, notes });
    explainSubstitutions(skill, target, { diagnostics, notes });
    const fields = translatePolicy(skill, target, { files, changes, diagnostics, notes });
    explainReferences(skill, target, { notes });
    reportHostText(skill, target, diagnostics);
    // A skill that needed nothing is passed through byte for byte.
    if (body !== skill.body || notes.length || fields.changed) text = printSkill(fields.attributes, renderNotes(skill, target, notes) + body);
    const problems = checkMetadata(fields.changed ? fields.attributes : skill.attributes, { folderName: skill.name, extraFields: Object.values(target.fields).concat(target.hideFromUserField ?? []) });
    if (problems.length) throw new Error(`Internal error: ${skill.name} for ${targetId} would be invalid: ${problems.join('; ')}`);
  }

  const missing = [...new Set(skill.dependencies.map(d => d.name))].filter(n => !included.has(n) && n !== skill.name);
  if (missing.length) diagnostics.push(diagnostic('warning', 'dependency-not-included', `Uses skills that are not part of this export: ${list(missing, 20)}.`, skill.dependencies.filter(d => missing.includes(d.name)).map(d => `SKILL.md:${d.line}`)));

  const data = Buffer.from(text);
  const original = skill.files.find(f => f.path === 'SKILL.md');
  const unchanged = text === skill.text;
  files.unshift({ path: 'SKILL.md', data: unchanged ? original.data : data, bytes: unchanged ? original.bytes : data.length, sha256: unchanged ? original.sha256 : sha256(data), executable: false, origin: unchanged ? 'copied' : 'converted' });
  if (skill.inheritedLicense) {
    files.push({ path: 'LICENSE', data: skill.inheritedLicense, bytes: skill.inheritedLicense.length, sha256: sha256(skill.inheritedLicense), executable: false, origin: 'copied' });
    changes.push({ type: 'license-added', detail: skill.license.inheritedFile });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { target: targetId, name: skill.name, original: skill.text, files, changes, diagnostics };
}

const where = item => `${item.file}:${item.line}`;
const code = value => '`' + value + '`';

/**
 * Rename tools where the target documents a name, and explain every other
 * reference in a note.
 *
 * Only a one-for-one rename touches the author's prose. Replacing a name with a
 * description ("the user-question tool") was tried and dropped: it broke
 * sentences and garbled skills that are not written in English. See
 * docs/decisions.md.
 */
function rewriteTools(skill, target, { changes, diagnostics, notes }) {
  const renamed = new Map(), explained = new Map();
  let body = '', index = 0;
  for (const tool of skill.tools) {
    const name = target.tools[tool.capability]?.emit ?? null;
    if (name === tool.token) continue;
    if (name && tool.file === 'SKILL.md' && tool.kind === 'name' && !tool.qualified && skill.source.platform) {
      body += skill.body.slice(index, tool.start) + (skill.body[tool.start] === '`' ? code(name) : name);
      index = tool.end;
      const entry = renamed.get(tool.token) ?? { to: name, count: 0 };
      entry.count++;
      renamed.set(tool.token, entry);
      continue;
    }
    const entry = explained.get(tool.token) ?? { ...tool, name, calls: [] };
    if (tool.kind === 'call') entry.calls.push(where(tool));
    explained.set(tool.token, entry);
  }
  body += skill.body.slice(index);
  for (const [from, { to, count }] of renamed) changes.push({ type: 'tool-renamed', from, to, count });

  // Several names can share a capability (TaskCreate, TaskUpdate), and one note covers them.
  const groups = new Map();
  for (const entry of explained.values()) {
    const key = entry.platform + entry.capability;
    const group = groups.get(key) ?? { ...entry, tokens: [], calls: [] };
    group.tokens.push(entry.token);
    group.calls.push(...entry.calls);
    groups.set(key, group);
  }
  for (const { platform, capability, tokens, name, calls } of groups.values()) {
    const { noun, fallback } = CAPABILITIES[capability];
    const owner = PLATFORMS[platform].label;
    const schema = calls.length ? ' Follow its own argument schema, not the one shown.' : '';
    notes.push(name
      ? `${list(tokens.map(code))}: ${owner}'s ${noun}. Use ${code(name)} here.${schema}`
      : `${list(tokens.map(code))}: ${owner}'s ${noun}. Use the equivalent here${fallback ? `; if there is none, ${fallback}` : ''}.${schema}`);
    if (calls.length) diagnostics.push(diagnostic('warning', 'tool-call', `${list(tokens)} is shown with ${owner} arguments, which other hosts do not accept. A note explains this to the agent; rewriting the example is better.`, calls));
    diagnostics.push(diagnostic('info', 'tool-note', name ? `${list(tokens)} was left as written where a rename would not be safe; a note names ${name}.` : `${target.label} has no documented name for a ${noun}; a note explains ${list(tokens)}.`));
  }
  return body;
}

function explainSubstitutions(skill, target, { diagnostics, notes }) {
  if (target.substitutions) return;
  const of = kind => skill.substitutions.filter(s => s.kind === kind);
  const names = kind => list(of(kind).map(s => code(s.token)), 6);
  const adapted = (kind, note, message) => {
    if (!of(kind).length) return;
    notes.push(note());
    diagnostics.push(diagnostic('info', 'placeholder', message, of(kind).map(where)));
  };
  adapted('arguments', () => {
    const named = skill.policy.argumentNames.length ? ` Named arguments, in order: ${skill.policy.argumentNames.join(', ')}.` : '';
    return `${names('arguments')}: replace with the text the user gave with the request.${named} Ask if it is missing.`;
  }, `${target.label} does not fill in skill arguments; a note tells the agent to do it.`);
  adapted('skill-dir', () => `${names('skill-dir')}: replace with the absolute path of the folder that holds this SKILL.md.`, `${target.label} does not fill in the skill folder; a note tells the agent to do it.`);
  adapted('project-dir', () => `${names('project-dir')}: replace with the root folder of the user's project.`, `${target.label} does not fill in the project folder; a note tells the agent to do it.`);
  adapted('session', () => `${names('session')}: not provided here. Use a value of your own, such as the current time.`, `${target.label} has no equivalent value; a note tells the agent to choose one.`);
  if (of('plugin-dir').length) {
    notes.push(`${names('plugin-dir')}: this folder belongs to the original plugin and was not exported. Tell the user before a step that needs it.`);
    diagnostics.push(diagnostic('warning', 'plugin-files', 'Uses files of the plugin that contained the skill. They are outside the skill folder and were not exported.', of('plugin-dir').map(where)));
  }
  if (of('command').length) {
    notes.push('Text of the form !`command` was meant to be replaced by that command\'s output. It has not been run. Run it yourself if it is needed and permitted.');
    diagnostics.push(diagnostic('warning', 'dynamic-command', `Commands that Claude Code runs while loading the skill are plain text in ${target.label}.`, of('command').map(where)));
  }
}

/** Carry invocation, permission and execution settings over, or say what was lost. */
function translatePolicy(skill, target, { files, changes, diagnostics, notes }) {
  const { policy, metadata, extras } = skill;
  const attributes = { name: skill.name, description: skill.description, ...metadata };
  const native = {};
  const f = target.fields;
  const lost = (severity, field, message) => diagnostics.push(diagnostic(severity, 'field:' + field, message));
  const keep = (key, value) => { if (value !== undefined && f[key]) { native[f[key]] = value; return true; } return value === undefined; };

  if (!policy.modelInvocable) {
    let handled = false;
    if (f.manualOnly) {
      native[f.manualOnly] = true;
      handled = !target.partial?.manualOnly;
    } else if (target.sidecar?.handles.includes('manualOnly')) handled = writeSidecar(target.sidecar, files, changes, diagnostics);
    if (!handled) {
      attributes.description = MANUAL_PREFIX + attributes.description;
      notes.push('Run this skill only if the user explicitly asked for it. Otherwise stop here.');
      changes.push({ type: 'manual-guard', detail: 'description and note' });
      lost('warning', 'disable-model-invocation', f.manualOnly
        ? `Kept, but ${target.partial.manualOnly}. The description also says that the skill is for manual use.`
        : `${target.label} has no documented way to stop an agent from starting a skill by itself. The description now says that it is for manual use, which the agent may still ignore.`);
    }
  }
  if (!policy.userInvocable) {
    if (f.userInvocable) native[f.userInvocable] = false;
    else if (target.hideFromUserField) native[target.hideFromUserField] = true;
    else lost('info', 'user-invocable', `${target.label} cannot hide a skill from its command list; the user will see it.`);
  }
  if (policy.whenToUse && !keep('whenToUse', policy.whenToUse)) attributes.description = attributes.description.replace(/([^.!?])$/, '$1.') + ' ' + policy.whenToUse;
  if (policy.paths.length && !keep('paths', policy.paths)) {
    notes.push(`Written for work on files that match: ${policy.paths.map(code).join(', ')}.`);
    lost('warning', 'paths', `${target.label} cannot limit a skill to matching files; it may be chosen for other work.`);
  }
  if (policy.argumentHint !== undefined && !keep('argumentHint', policy.argumentHint)) lost('info', 'argument-hint', `${target.label} does not show argument hints.`);
  if (policy.argumentNames.length) keep('argumentNames', policy.argumentNames);
  if (policy.context === 'fork' && !f.context) {
    notes.push(`Written to run in a separate subagent${policy.agent ? ` of type ${code(policy.agent)}` : ''}. Delegate it if this agent can; otherwise do the work here.`);
    lost('warning', 'context', `${target.label} cannot start a skill in its own subagent; a note asks the agent to delegate.`);
  }
  if (policy.disallowedTools !== undefined && !keep('disallowedTools', policy.disallowedTools)) {
    notes.push(`Do not use these tools, or their equivalents here, while following this skill: ${[policy.disallowedTools].flat().map(code).join(', ')}.`);
    lost('warning', 'disallowed-tools', `${target.label} does not enforce this restriction; a note asks the agent to respect it.`);
  }
  if (policy.hooks !== undefined && !keep('hooks', policy.hooks)) lost('warning', 'hooks', `Hooks are not exported. Anything they enforced (${list(isPlainObject(policy.hooks) ? Object.keys(policy.hooks) : ['unknown events'])}) no longer happens.`);
  // Tool grants name one host's tools and widen permissions, so they never cross hosts.
  if (policy.allowedTools !== undefined) lost('info', 'allowed-tools', `Permission grants are not transferred. ${target.label} will ask for approval as usual.`);
  for (const [key, field] of [['model', 'model'], ['effort', 'effort'], ['shell', 'shell'], ['icon', 'icon'], ['color', 'color']]) {
    if (policy[key] !== undefined && !keep(key, policy[key])) lost('info', field, `${target.label} has no equivalent setting.`);
  }

  // The specification reserves metadata for exactly this: fields of other tools.
  const moved = [], dropped = [];
  const carried = { ...metadata.metadata };
  for (const [key, value] of Object.entries(extras)) {
    const text = Array.isArray(value) && value.every(v => typeof v !== 'object') ? value.join(', ') : typeof value === 'string' ? value : null;
    if (text !== null && !Object.hasOwn(carried, key)) { carried[key] = text; moved.push(key); } else dropped.push(key);
  }
  if (moved.length) { attributes.metadata = carried; diagnostics.push(diagnostic('info', 'fields-moved', `Fields outside the specification were moved into metadata: ${moved.join(', ')}.`)); }
  if (dropped.length) diagnostics.push(diagnostic('info', 'fields-dropped', `Fields without an equivalent were left out and are in the report: ${dropped.join(', ')}.`));

  if (attributes.description.length > LIMITS.description) {
    notes.push('Full description: ' + attributes.description.replace(/\s+/g, ' '));
    attributes.description = attributes.description.slice(0, LIMITS.description - 1).replace(/\s+\S*$/, '') + '…';
    diagnostics.push(diagnostic('warning', 'description-shortened', `Shortened to the limit of ${LIMITS.description} characters. The full text is in the notes, but agents choose skills by the short one.`));
  }
  if (attributes.compatibility?.length > LIMITS.compatibility) {
    notes.push('Requirements: ' + attributes.compatibility.replace(/\s+/g, ' '));
    delete attributes.compatibility;
    diagnostics.push(diagnostic('info', 'compatibility-moved', `Longer than ${LIMITS.compatibility} characters; moved into the notes.`));
  }
  const result = { ...attributes, ...native };
  return { attributes: result, changed: !sameFields(result, skill.attributes) };
}

function sameFields(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => JSON.stringify(a[k]) === JSON.stringify(typeof b[k] === 'string' && k === 'description' ? b[k].trim() : b[k]));
}

function writeSidecar(sidecar, files, changes, diagnostics) {
  const existing = files.find(f => f.path === sidecar.path);
  let settings = null;
  if (existing) {
    try { settings = parse(existing.data.toString('utf8'), { maxAliasCount: 20 }); } catch { settings = undefined; }
    if (settings !== null && (!isPlainObject(settings) || (settings.policy !== undefined && !isPlainObject(settings.policy)))) {
      diagnostics.push(diagnostic('warning', 'sidecar-unreadable', `${sidecar.path} could not be read, so it was left as it is.`));
      return false;
    }
  }
  if (settings?.policy?.allow_implicit_invocation === false) return true;
  const data = Buffer.from(sidecar.render(settings));
  const file = { path: sidecar.path, data, bytes: data.length, sha256: sha256(data), executable: false, origin: existing ? 'converted' : 'generated' };
  if (existing) files[files.indexOf(existing)] = file; else files.push(file);
  changes.push({ type: 'invocation-policy', detail: sidecar.path });
  return true;
}

function explainReferences(skill, target, { notes }) {
  const qualified = skill.dependencies.filter(d => d.form === 'qualified');
  if (qualified.length) notes.push(`${list(qualified.map(d => code(d.text)))}: skills from the same collection. They are exported without the prefix.`);
  const commands = [...new Set(skill.dependencies.filter(d => d.form === 'command').map(d => d.name))];
  if (!commands.length || target.invoke?.('x') === '/x') return;
  const example = commands[0];
  notes.push(target.invoke
    ? `${list(commands.map(n => code('/' + n)))}: other skills. ${target.label} writes them as ${code(target.invoke(example))}.`
    : `${list(commands.map(n => code('/' + n)))}: other skills. Load them by name.`);
}

const HOST_TEXT = {
  'host-path': 'Mentions folders of another host. Check whether they exist where the skill will be used',
  'host-command': 'Mentions built-in commands of another host',
  'host-feature': 'Relies on a feature that only one host has',
  'agent-fields': "Sets subagent options that belong to one host's tool",
  'model-choice': 'Names specific models, which may not be available'
};

function reportHostText(skill, target, diagnostics) {
  for (const [kind, message] of Object.entries(HOST_TEXT)) {
    const hits = skill.hostText.filter(h => h.kind === kind && h.host !== target.signals.dir);
    if (hits.length) diagnostics.push(diagnostic('warning', kind, `${message}: ${list(hits.map(h => h.token))}.`, hits.map(where).slice(0, 20)));
  }
}

function renderNotes(skill, target, notes) {
  if (!notes.length) return '';
  const from = skill.source.platform && skill.source.platform !== 'universal' ? ` from ${PLATFORMS[skill.source.platform].label}` : '';
  const to = target.id === 'universal' ? '' : ` for ${target.label}`;
  // "-->" in author text would end the block early on the next conversion.
  const lines = notes.map(n => '- ' + n.replaceAll('-->', '--\u203A'));
  return `<!-- skillbridge:begin -->\n**Compatibility notes** (converted${from}${to})\n\n${lines.join('\n')}\n<!-- skillbridge:end -->\n\n`;
}
