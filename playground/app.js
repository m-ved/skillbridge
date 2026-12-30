// The page. Everything that comes from a repository is shown as text: all of it
// goes through h(), which can only make text and a few harmless attributes.
import { PLATFORMS, TARGETS } from './compiler/platforms/index.js';
import { printable } from './compiler/report.js';
import { Engine } from './engine/client.js';
import { LIMITS, megabytes } from './engine/limits.js';

const $ = id => document.getElementById(id);
const REPOSITORY = 'https://github.com/m-ved/skillbridge', EXAMPLE_SOURCE = 'm-ved/skillbridge/examples/claude-code/release-kit';
const EXAMPLES = [
  { label: 'Release kit', source: null, title: 'Built into this page, needs no network' },
  { label: 'obra/superpowers', source: 'obra/superpowers/skills' },
  { label: 'anthropics/skills: PDF', source: 'anthropics/skills/skills/pdf' },
  { label: 'garrytan/gstack: guard', source: 'garrytan/gstack/guard' }
];
const SHAPES = {
  check: 'M3 8.5l3.2 3.2L13 4.8', alert: 'M8 2.2l6.2 11.3H1.8zM8 6.6v3.2M8 11.8v.1', info: 'M8 14.2A6.2 6.2 0 108 1.8a6.2 6.2 0 000 12.4zM8 7.4v3.6M8 5v.1', download: 'M8 2v8M4.8 7L8 10.2 11.2 7M2.5 13.5h11',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3', play: 'M4.5 3l8 5-8 5z', stop: 'M4 4h8v8H4z', sun: 'M8 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6zM8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9',
  moon: 'M13.5 9.6A5.8 5.8 0 016.4 2.5a5.8 5.8 0 107.1 7.1z', system: 'M2 3h12v8H2zM6 14h4M8 11v3', shield: 'M8 1.8l5 1.9v4c0 3-2 5.4-5 6.5-3-1.1-5-3.5-5-6.5v-4zM8 5.4v3M8 10.6v.1', link: 'M6.8 9.2a2.6 2.6 0 003.7 0l2.3-2.3a2.6 2.6 0 00-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 00-3.7 0L3.2 9.1a2.6 2.6 0 003.7 3.7l.8-.8'
};
const ATTRIBUTES = new Set(['class', 'id', 'type', 'role', 'title', 'tabindex', 'value', 'max', 'for', 'scope', 'colspan', 'name', 'placeholder', 'open']);

/** Make an element. Text stays text, and signs that hide or turn it around become visible. */
function h(tag, options = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name === 'checked') element.checked = value;
    else if (name === 'href') { if (!value.startsWith('https://github.com/')) throw new Error('Unexpected address'); element.setAttribute(name, value); }
    else if (ATTRIBUTES.has(name) || name.startsWith('aria-')) element.setAttribute(name, printable(value === true ? '' : value));
    else throw new Error('Unexpected attribute: ' + name);
  }
  element.append(...children.flat(3).filter(child => child !== null && child !== undefined && child !== false).map(child => child instanceof Node ? child : printable(child, { multiline: true })));
  return element;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', SHAPES[name]);
  svg.append(path);
  return svg;
}
const clip = (text, most = LIMITS.messageLength) => text.length > most ? text.slice(0, most) + '…' : text;
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const label = target => target === 'universal' ? 'Universal' : PLATFORMS[target].label;
const say = text => { $('status').textContent = text; };

const engine = new Engine();
const state = { targets: new Set(['codex', 'cursor', 'opencode']), source: null, data: null, skill: null, target: null, split: false, whole: false, filter: '', review: false, run: 0 };
const chosen = () => TARGETS.filter(t => state.targets.has(t));

// ---- Form

function button(text, name, onclick, options = {}) { return h('button', { type: 'button', onclick, ...options }, name && icon(name), text); }

function setBusy(busy) {
  const go = $('go');
  go.replaceChildren(icon(busy ? 'stop' : 'play'), busy ? 'Stop' : 'Check');
  go.classList.toggle('stop', busy);
  state.busy = busy;
}

function buildForm() {
  $('examples').append(...EXAMPLES.map(({ label: text, source, title }) => button(text, null, () => { $('source').value = source ?? EXAMPLE_SOURCE; check(source); }, { class: 'quiet', title })));
  // The target that most agents can read comes last, because it explains itself least.
  $('targets').append(...[...TARGETS.filter(t => t !== 'universal'), 'universal'].map(target => h('label', { class: 'chip', title: target === 'universal' ? 'For agents that are not listed' : `Folder ${PLATFORMS[target].skillDirs.project}` },
    h('input', { type: 'checkbox', name: 'target', value: target, checked: state.targets.has(target), onchange: event => { if (event.target.checked) state.targets.add(target); else state.targets.delete(target); targetsChanged(); } }), h('span', {}, icon('check'), label(target)))));
  $('form').addEventListener('submit', event => {
    event.preventDefault();
    if (state.busy) return stop();
    const source = $('source').value.trim();
    if (!source) return fieldError('Enter a repository, or click an example.');
    check(source === EXAMPLE_SOURCE ? null : source);
  });
  $('source').addEventListener('input', () => fieldError(''));
  const themes = { system: 'Like the system', light: 'Light', dark: 'Dark' }, current = () => document.documentElement.dataset.theme ?? 'system';
  $('theme').append(...Object.entries(themes).map(([name, title]) => button(null, { system: 'system', light: 'sun', dark: 'moon' }[name], () => {
    if (name === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = name;
    try { if (name === 'system') localStorage.removeItem('skillbridge-theme'); else localStorage.setItem('skillbridge-theme', name); } catch { /* Not remembered. */ }
    for (const other of $('theme').children) other.setAttribute('aria-pressed', other.getAttribute('aria-label') === themes[current()]);
  }, { 'aria-label': title, title, 'aria-pressed': String(current() === name) })));
  setBusy(false);
}
function fieldError(text) {
  $('source-error').textContent = text;
  if (text) { $('source').setAttribute('aria-invalid', 'true'); $('source').focus(); } else $('source').removeAttribute('aria-invalid');
}

// ---- Running

const STAGES = [['commit', 'Find the commit'], ['listing', 'List the files'], ['files', 'Get the skills'], ['converting', 'Convert']];

function showProgress() {
  const steps = Object.fromEntries(STAGES.map(([id, text]) => [id, h('li', {}, h('span', { class: 'ring', 'aria-hidden': 'true' }), text)]));
  const bar = h('progress', { max: 1, 'aria-label': 'Files received' }), detail = h('p', {}, 'Asking GitHub');
  $('results').replaceChildren(h('div', { class: 'card working' }, h('ol', {}, Object.values(steps)), bar, detail));
  let last = null;
  return ({ stage, done, total, bytes, totalBytes }) => {
    if (stage !== last) {
      last = stage;
      const at = STAGES.findIndex(([id]) => id === stage);
      STAGES.forEach(([id], i) => { steps[id].className = i < at ? 'done' : ''; if (i === at) steps[id].setAttribute('aria-current', 'step'); else steps[id].removeAttribute('aria-current'); if (i < at) steps[id].firstChild.replaceWith(icon('check')); });
      say(STAGES[at][1]);
      if (stage !== 'files') { bar.removeAttribute('value'); detail.textContent = stage === 'converting' ? 'The compiler is reading the skills' : 'Asking GitHub'; }
    }
    if (stage === 'files') { bar.value = totalBytes ? bytes / totalBytes : 0; detail.textContent = `${done.toLocaleString('en')} of ${count(total, 'file')}, ${megabytes(bytes)} of ${megabytes(totalBytes)}`; }
  };
}

/** Check a source. Null stands for the example in the page. `quietly` is for the first look, which nobody asked for. */
async function check(source, { quietly = false } = {}) {
  fieldError('');
  if (!chosen().length) return targetsChanged();
  const run = ++state.run, started = performance.now(), targets = chosen();
  Object.assign(state, { source, data: null, skill: null, target: null, filter: '', review: false });
  setBusy(true);
  const onProgress = showProgress();
  try {
    const data = await engine.run('open', { source, targets }, { onProgress: p => { if (run === state.run) onProgress(p); } });
    if (run !== state.run) return;
    state.seconds = (performance.now() - started) / 1000;
    if (!quietly) remember();
    showResult(data);
    if (!quietly) $('results').scrollIntoView({ block: 'start' });
    // Somebody may have chosen other agents in the meantime.
    if (chosen().join() !== targets.join()) await targetsChanged();
  } catch (problem) { if (run === state.run) showProblem(problem); } finally { if (run === state.run) setBusy(false); }
}
function stop() { engine.stop(); }

async function targetsChanged() {
  $('targets-error').textContent = chosen().length ? '' : 'Choose at least one agent.';
  if (!chosen().length || !state.data) return;
  const run = ++state.run;
  try {
    const data = await engine.run('convert', { targets: chosen() });
    if (run !== state.run) return;
    if (location.hash) remember();
    showResult(data);
  } catch (problem) { if (run === state.run) showProblem(problem); }
}

/** A link that fills in this form again. It never starts anything by itself. */
function remember() {
  const values = new URLSearchParams({ ...(state.source && { source: state.source }), targets: chosen().join(',') });
  history.replaceState(null, '', '#' + values);
}
function recall() {
  if (!location.hash.includes('=')) return false;
  const values = new URLSearchParams(location.hash.slice(1)), source = (values.get('source') ?? '').slice(0, 500), targets = (values.get('targets') ?? '').split(',').filter(t => TARGETS.includes(t));
  if (targets.length) state.targets = new Set(targets);
  $('source').value = source;
  return !!source;
}

// ---- The same on the command line

function command() {
  const github = state.data?.report.source.type === 'github' ? state.data.report.source : null;
  let source = state.source ?? EXAMPLE_SOURCE;
  if (github) {
    if (github.path.includes('@')) return null; // The short form has no way to write this.
    source = `${github.repository}${github.path === '.' ? '' : '/' + github.path}@${github.commit}`;
  }
  // The name of a folder comes from the repository, and this text is meant for a shell.
  if (printable(source) !== source) return null;
  const quoted = /^[\w@%+=:,./-]+$/.test(source) ? source : `'${source.replaceAll("'", "'\\''")}'`;
  return `npx github:m-ved/skillbridge convert ${quoted} --targets ${chosen().join(',')}`;
}
async function copy(text, element) {
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  const before = [...element.childNodes];
  element.replaceChildren(icon(done ? 'check' : 'alert'), done ? 'Copied' : 'Not allowed here');
  say(done ? 'Copied' : 'Copying is not allowed here');
  setTimeout(() => element.replaceChildren(...before), 1600);
}
const commandLine = text => text && h('div', { class: 'command' }, h('code', {}, text), button('Copy', 'copy', event => copy(text, event.currentTarget)));

// ---- Problems

function showProblem({ code, message, data = {} }) {
  state.data = null;
  const retry = button('Try again', null, () => check(state.source)), example = button('Show the built-in example', null, () => { $('source').value = EXAMPLE_SOURCE; check(null); });
  const known = {
    stopped: { title: 'Stopped', text: 'Nothing was kept.', actions: [retry, example], calm: true },
    'not-found': { title: 'Repository not found', text: `GitHub has no public repository ${data.name}. It may be private, renamed or misspelt. The playground can only read public ones.`, actions: [example] },
    'no-ref': { title: 'Branch, tag or commit not found', text: message, actions: [example] },
    'no-folder': { title: 'Folder not found', text: `${data.name} has no folder "${data.folder}" at this commit.`, actions: [button('Check the whole repository', null, () => open(data.name))] },
    'no-skills': { title: 'No skills found', text: `${message} A skill is a folder with a file named SKILL.md.`, actions: [example] },
    'rate-limit': { title: 'GitHub needs a break', text: `${message} ${data.resetAt ? `You can continue at ${new Date(data.resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Please wait some minutes.'} The command line has no such limit.`, actions: [retry, example], cli: true },
    incomplete: { title: 'Too large to read completely', text: `${message} A part of it could give a wrong result, so nothing was converted. The command line can read it.`, actions: [example], cli: true },
    'too-large': { title: 'Too much for one check', text: `${message}${data.folders?.length ? ' Choose a folder:' : ' Enter a folder of the repository, or use the command line.'}`, actions: (data.folders ?? []).map(({ folder, skills }) => button(`${folder} (${count(skills, 'skill')})`, null, () => open(`${data.name}/${folder}`))), cli: true },
    changed: { title: 'The content did not match', text: `${message} The result would not be reliable, so nothing was converted.`, actions: [retry] },
    network: { title: 'GitHub could not be read', text: message, actions: [retry, example] },
    slow: { title: 'GitHub did not answer in time', text: message, actions: [retry, example] },
    timeout: { title: 'This took too long', text: `${message} Enter a smaller folder, or use the command line.`, actions: [retry, example], cli: true },
    duplicates: { title: 'The same skill occurs more than once', text: 'Enter the folder that you mean.', detail: message, actions: [] }
  }[code];
  if (code === 'input') { $('results').replaceChildren(); return fieldError(`${message} Use owner/repo, owner/repo/folder@branch, or a link to github.com.`); }
  const { title, text, detail, actions = [retry], calm, cli } = known ?? { title: 'The skills could not be converted', text: message, actions: [retry, example] };
  say(title);
  $('results').replaceChildren(h('div', { class: `card message${calm ? ' calm' : ''}` }, icon(calm ? 'info' : 'alert'), h('div', {}, h('h2', {}, title), h('p', {}, clip(text)), detail && h('pre', {}, clip(detail, 1200)), actions.length > 0 && h('div', { class: 'actions' }, actions), cli && command() && [h('p', { class: 'or' }, 'Or on the command line:'), commandLine(command())])));
}
function open(source) { $('source').value = source; check(source); }

// ---- Result

const warnings = (skill, output) => [...skill.diagnostics, ...output.diagnostics].filter(d => d.severity === 'warning').length;

function showResult(data) {
  state.data = data;
  const { report } = data, skills = report.skills;
  // Begin where there is something to see: the skill with the most findings.
  if (!skills.some(s => s.name === state.skill)) state.skill = [...skills].sort((a, b) => weight(b) - weight(a))[0]?.name ?? null;
  if (!report.targets.includes(state.target)) state.target = [...(skills.find(s => s.name === state.skill)?.outputs ?? [])].sort((a, b) => telling(b) - telling(a))[0]?.target ?? report.targets[0];
  say(`${count(skills.length, 'skill')}: ${report.summary.ready} ready, ${report.summary.review} to review`);
  $('results').replaceChildren(h('div', { class: 'stack' }, overview(data), h('div', { id: 'detail', class: 'card' })));
  if (state.skill) showDetail(); else $('detail').remove();
}
// A rule that had to move explains best what this is about.
const isRule = change => change.type === 'invocation-policy' || change.type === 'manual-guard';
const telling = output => output.changes.length + (output.changes.some(c => c.type === 'invocation-policy') ? 20 : output.changes.some(isRule) ? 10 : 0);
const weight = skill => skill.outputs.reduce((sum, o) => sum + o.changes.length + o.diagnostics.length, 0);

function overview({ report, size }) {
  const { summary, source, failures } = report, isExample = source.type !== 'github', total = summary.ready + summary.review;
  const heading = isExample ? 'An example: two skills written for Claude Code' : source.repository + (source.path === '.' ? '' : '/' + source.path);
  const origin = isExample ? 'Built into this page. One of them may only run when you ask for it.' : ['Commit ', h('a', { class: 'mono', href: `https://github.com/${source.repository}/tree/${source.commit}` }, source.commit.slice(0, 10)), `, checked in ${state.seconds.toFixed(1)} s`];
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' }), parts = [['ok', summary.ready], ['warn', summary.review]].filter(([, n]) => n).map(([name, n]) => { const part = h('i', { class: name }); part.style.flex = String(n); return part; });
  bar.append(...parts);
  const zip = button('Download ZIP', 'download', event => download(event.currentTarget)), text = command();
  const body = h('tbody', {}), box = h('div', { class: 'table', tabindex: 0, role: 'region', 'aria-label': 'Compatibility of each skill' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Skill'), report.targets.map(t => h('th', { scope: 'col' }, label(t))))), body));
  const fill = () => {
    const shown = report.skills.filter(s => s.name.includes(state.filter.toLowerCase()) && (!state.review || s.outputs.some(o => o.status === 'review')));
    body.replaceChildren(...shown.slice(0, LIMITS.shownSkills).map(skill => h('tr', {}, h('th', { scope: 'row', title: skill.path }, skill.name), skill.outputs.map(output => {
      const found = warnings(skill, output), ok = output.status === 'ready';
      return h('td', {}, button(ok ? 'Ready' : `${found} to review`, ok ? 'check' : 'alert', () => { select(skill.name, output.target); $('detail').scrollIntoView({ block: 'start' }); }, { class: `pill ${ok ? 'ok' : 'warn'}`, 'aria-pressed': String(skill.name === state.skill && output.target === state.target), 'aria-label': `${skill.name} for ${label(output.target)}: ${ok ? 'ready' : `${found} to review`}` }));
    }))));
    if (shown.length > LIMITS.shownSkills) body.append(h('tr', {}, h('td', { colspan: report.targets.length + 1, class: 'muted' }, `And ${count(shown.length - LIMITS.shownSkills, 'more skill')}. Use the search field to find one.`)));
    if (!shown.length) body.append(h('tr', {}, h('td', { colspan: report.targets.length + 1, class: 'muted' }, 'No skill matches.')));
  };
  fill();
  state.refresh = () => { fill(); reveal(); };
  // The table scrolls by itself. What is shown below should be visible in it.
  const reveal = () => { const row = body.querySelector('[aria-pressed="true"]')?.closest('tr'); if (row && (row.offsetTop < box.scrollTop + 40 || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = row.offsetTop - box.clientHeight / 2; };
  requestAnimationFrame(reveal);
  const tools = report.skills.length > 6 && h('div', { class: 'tools' }, h('input', { type: 'search', placeholder: 'Find a skill', 'aria-label': 'Find a skill', oninput: event => { state.filter = event.target.value; fill(); } }), summary.review > 0 && h('label', {}, h('input', { type: 'checkbox', onchange: event => { state.review = event.target.checked; fill(); } }), 'Only what needs a review'));
  return h('div', { class: 'card' },
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', {}, heading), h('p', { class: 'muted' }, origin),
        h('p', { class: 'counts' }, h('span', {}, h('b', {}, summary.skills), summary.skills === 1 ? ' skill' : ' skills'), h('span', { class: 'dot ok' }, icon('check'), `${summary.ready} ready`), summary.review > 0 && h('span', { class: 'dot warn' }, icon('alert'), `${summary.review} to review`), summary.failed > 0 && h('span', { class: 'dot bad' }, icon('alert'), `${summary.failed} not converted`))),
      h('div', { class: 'actions' }, total > 0 && !size.tooLarge && zip, text && button('Copy command', 'copy', event => copy(text, event.currentTarget)), !isExample && button('Copy link', 'link', event => copy(location.href, event.currentTarget)))),
    bar, tools, total > 0 && box,
    size.tooLarge && note('alert', `The result is larger than ${megabytes(LIMITS.outputBytes)} or ${LIMITS.outputFiles.toLocaleString('en')} files, so there is no ZIP. Choose fewer agents or a smaller folder, or use the command.`),
    failures.length > 0 && h('div', { class: 'detail-body' }, h('h3', {}, 'Not converted'), h('ul', { class: 'notes' }, failures.slice(0, 50).map(f => h('li', { class: 'warn' }, icon('alert'), h('p', {}, clip(f.error), h('small', {}, clip(f.path))))), failures.length > 50 && h('li', {}, h('span', {}), h('p', {}, `And ${failures.length - 50} more. The report in the ZIP has all of them.`)))),
    note('shield', 'Ready means that no known problem was found, not that a skill is safe. Read it before you give it to an agent.'));
}
const note = (name, text) => h('p', { class: 'caution' }, icon(name), h('span', {}, text));

function select(skill, target) { Object.assign(state, { skill, target }); state.refresh(); showDetail(); }

const CHANGES = {
  'tool-renamed': c => `The tool ${c.from} is called ${c.to} there${c.count > 1 ? ` (${c.count} places)` : ''}.`,
  'command-disarmed': c => `Text that the agent would run while loading stays text (${count(c.count, 'place')}).`,
  'license-added': c => `The license was copied along, from ${c.detail}.`,
  'invocation-policy': c => `"Only when I ask" is kept. The setting moved to ${c.detail}, where ${label(state.target)} reads it.`,
  'manual-guard': c => `"Only when I ask" is kept as a written rule, in the ${c.detail}, because ${label(state.target)} has no sure setting for it.`
};

async function showDetail() {
  const { report } = state.data, skill = report.skills.find(s => s.name === state.skill), output = skill.outputs.find(o => o.target === state.target), found = [...output.diagnostics, ...skill.diagnostics];
  const of = severity => found.filter(d => d.severity === severity), places = d => d.locations?.length ? h('small', {}, clip(d.locations.slice(0, 6).join(', ')), d.locations.length > 6 && `, and ${d.locations.length - 6} more`) : null;
  const rows = [
    ...of('warning').map(d => h('li', { class: 'warn', title: d.code }, icon('alert'), h('p', {}, clip(d.message), places(d)))),
    ...[...output.changes].sort((a, b) => isRule(b) - isRule(a)).map(c => h('li', { class: 'ok' }, icon('check'), h('p', {}, CHANGES[c.type]?.(c) ?? c.type))),
    ...of('info').map(d => h('li', { class: 'info', title: d.code }, icon('info'), h('p', {}, clip(d.message), places(d))))
  ];
  const targets = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Agent' }, report.targets.map(t => button(label(t), null, () => { select(skill.name, t); $('detail').querySelector('.segmented [aria-pressed="true"]')?.focus(); }, { 'aria-pressed': String(t === state.target) })));
  const files = h('section', {}, h('p', { class: 'muted' }, 'Comparing'));
  $('detail').replaceChildren(
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', {}, skill.name), h('p', { class: 'facts' }, h('span', {}, skill.detected.platform === 'universal' ? 'Not written for one agent' : `Written for ${skill.detected.platform ? label(skill.detected.platform) : 'several agents'}`), h('span', {}, skill.license.id ? `License ${clip(String(skill.license.id), 60)}` : 'No license found'), skill.license.restricted && h('span', { class: 'dot warn' }, icon('alert'), 'License may not allow sharing'))),
      h('div', { class: 'scroll-x' }, targets)),
    h('div', { class: 'detail-body' },
      h('section', {}, h('h3', {}, `What happens to it in ${label(state.target)}`), rows.length ? h('ul', { class: 'notes' }, rows) : h('p', { class: 'muted' }, 'Nothing has to change. The skill is copied as it is.')),
      files));
  const run = state.run, shown = [state.skill, state.target, state.whole].join();
  try {
    const list = await engine.run('compare', { targets: report.targets, skill: state.skill, target: state.target, whole: state.whole });
    if (run === state.run && shown === [state.skill, state.target, state.whole].join()) files.replaceChildren(...compared(list));
  } catch (problem) { if (run === state.run) files.replaceChildren(h('p', { class: 'muted' }, `The files could not be compared: ${problem.message}`)); }
}

function compared(list) {
  const changed = list.filter(f => f.origin !== 'copied'), copied = list.filter(f => f.origin === 'copied');
  const choice = (name, options) => h('div', { class: 'segmented', role: 'group', 'aria-label': name }, options.map(([text, on, set]) => button(text, null, () => { set(); showDetail(); }, { 'aria-pressed': String(on) })));
  return [
    h('div', { class: 'files-head' }, h('h3', {}, 'Before and after'),
      h('div', { class: 'actions' },
        changed.length > 0 && choice('How much', [['Changes', !state.whole, () => { state.whole = false; }], ['Whole file', state.whole, () => { state.whole = true; }]]),
        changed.length > 0 && choice('Layout', [['Unified', !state.split, () => { state.split = false; }], ['Side by side', state.split, () => { state.split = true; }]]),
        button('This skill', 'download', event => download(event.currentTarget, state.skill, state.target), { 'aria-label': `Download ${state.skill} for ${label(state.target)}` }))),
    ...changed.map(f => h('article', { class: 'file' }, h('header', {}, h('span', { class: 'mono' }, f.path), h('span', { class: 'muted' }, f.origin === 'generated' ? 'New file' : 'Changed')), h('div', { class: `diff${state.split && f.origin !== 'generated' ? ' split' : ''}`, tabindex: 0, role: 'region', 'aria-label': `Changes in ${f.path}` }, state.split && f.origin !== 'generated' ? split(f) : unified(f)), f.hidden > 0 && h('p', { class: 'caution' }, icon('info'), h('span', {}, `${count(f.hidden, 'more line')} not shown. The download has the complete file.`)))),
    copied.length > 0 && h('p', { class: 'untouched' }, `Copied without a change: ${clip(copied.slice(0, 12).map(f => f.path).join(', '))}${copied.length > 12 ? `, and ${copied.length - 12} more` : ''}.`)
  ].filter(Boolean);
}
const kind = { '+': 'add', '-': 'del', ' ': '' }, spoken = { '+': 'added', '-': 'removed' };
const gap = (row, columns) => h('tr', { class: 'gap' }, h('td', { colspan: columns }, `Line ${row.after}`));

function unified({ rows }) {
  return h('table', {}, h('tbody', {}, rows.map(row => row.sign === '@' ? gap(row, 4) : h('tr', {}, h('td', { class: 'n' }, row.before ?? ''), h('td', { class: 'n' }, row.after ?? ''), h('td', { class: `s ${kind[row.sign]}` }, row.sign, spoken[row.sign] && h('span', { class: 'sr-only' }, spoken[row.sign])), h('td', { class: kind[row.sign] }, row.text)))));
}
function split({ rows }) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i].sign === '@') { out.push(gap(rows[i++], 6)); continue; }
    if (rows[i].sign === ' ') { out.push(pair(rows[i], rows[i])); i++; continue; }
    const removed = [], added = [];
    while (rows[i]?.sign === '-') removed.push(rows[i++]);
    while (rows[i]?.sign === '+') added.push(rows[i++]);
    for (let k = 0; k < Math.max(removed.length, added.length); k++) out.push(pair(removed[k], added[k]));
  }
  // A fixed layout takes its widths from here, not from the first row, which can be a gap.
  const columns = ['n', 's', '', 'n', 's', ''].map(name => h('col', { class: name && `col-${name}` }));
  return h('table', {}, h('colgroup', {}, columns), h('tbody', {}, out));
}
function pair(left, right) {
  const side = (row, number) => row ? [h('td', { class: 'n' }, row[number]), h('td', { class: `s ${kind[row.sign]}` }, row.sign), h('td', { class: kind[row.sign] }, row.text)] : [h('td', { class: 'n none' }), h('td', { class: 's none' }), h('td', { class: 'none' })];
  return h('tr', {}, side(left, 'before'), side(right, 'after'));
}

async function download(element, skill, target) {
  const before = [...element.childNodes];
  element.replaceChildren(icon('download'), 'Packing');
  try {
    const url = URL.createObjectURL(new Blob([await engine.run('zip', { targets: state.data.report.targets, skill, target })], { type: 'application/zip' })), anchor = document.createElement('a');
    const { source } = state.data.report, name = skill ? `${skill}-${target}` : source.type === 'github' ? source.repository.replace('/', '-') : 'release-kit';
    Object.assign(anchor, { href: url, download: `skillbridge-${name.replace(/[^\w.-]/g, '-')}.zip` });
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    element.replaceChildren(icon('check'), 'Downloaded');
    say('Downloaded');
  } catch (problem) { element.replaceChildren(icon('alert'), 'Failed'); say(problem.message); element.title = printable(problem.message); }
  setTimeout(() => element.replaceChildren(...before), 1800);
}

const prefilled = recall();
buildForm();
if (prefilled) {
  $('results').replaceChildren(h('div', { class: 'card message calm' }, icon('info'), h('div', {}, h('h2', {}, 'Ready to check'), h('p', {}, 'This link filled in the form. Nothing has been loaded yet.'), h('div', { class: 'actions' }, button('Check it', 'play', () => $('form').requestSubmit())))));
} else {
  $('source').value = EXAMPLE_SOURCE;
  check(null, { quietly: true });
}
window.addEventListener('hashchange', () => { if (location.hash.includes('source=')) location.reload(); });
