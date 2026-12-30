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
    else if (name === 'href') { if (!value.startsWith('https://github.com/')) throw new Error('Unexpected address'); element.setAttribute(name, value); element.rel = 'noopener noreferrer'; element.target = '_blank'; }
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
const state = { targets: new Set(['codex', 'cursor', 'opencode']), source: null, data: null, skill: null, target: null, split: false, whole: false, filter: '', review: false, run: 0, files: null };
// The one that needs an explanation comes last, everywhere.
const ORDER = [...TARGETS.filter(t => t !== 'universal'), 'universal'], chosen = () => ORDER.filter(t => state.targets.has(t));
const narrow = matchMedia('(max-width: 720px)');

// ---- Form

function button(text, name, onclick, options = {}) { return h('button', { type: 'button', onclick, ...options }, name && icon(name), text); }

function setBusy(busy) {
  const go = $('go');
  go.replaceChildren(...(busy ? [icon('stop'), 'Stop'] : ['Analyse & Convert']));
  go.classList.toggle('stop', busy);
  state.busy = busy;
}

function buildForm() {
  $('examples').append(...EXAMPLES.map(({ label: text, source, title }) => button(text, null, () => { $('source').value = source ?? ''; check(source); }, { class: 'quiet', title, 'aria-pressed': 'false' })));
  $('targets').append(...ORDER.map(target => h('label', { class: 'chip', title: `Folder ${PLATFORMS[target].skillDirs.project}` },
    h('input', { type: 'checkbox', name: 'target', value: target, checked: state.targets.has(target), onchange: event => { if (event.target.checked) state.targets.add(target); else state.targets.delete(target); targetsChanged(); } }), h('span', {}, icon('check'), label(target)))));
  const choose = list => { state.targets = new Set(list); for (const input of document.querySelectorAll('input[name=target]')) input.checked = state.targets.has(input.value); targetsChanged(); };
  $('choose').append(button('Select all', null, () => choose(ORDER), { class: 'link', 'aria-label': 'Select all platforms' }), button('Clear all', null, () => choose([]), { class: 'link', 'aria-label': 'Clear all platforms' }));
  $('form').addEventListener('submit', event => {
    event.preventDefault();
    if (state.busy) return stop();
    if (!chosen().length) { targetsChanged(); return document.querySelector('input[name=target]').focus(); }
    const source = $('source').value.trim();
    if (!source) return fieldError('Enter a repository, or choose an example.');
    check(source);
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
  $('results').replaceChildren(h('div', { class: 'card working' }, h('ol', {}, Object.values(steps)), bar, h('div', { class: 'under' }, detail, button('Stop', 'stop', stop))));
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
  EXAMPLES.forEach((example, i) => $('examples').children[i].setAttribute('aria-pressed', String(example.source === source)));
  const run = ++state.run, started = performance.now(), targets = chosen();
  $('results').inert = false;
  $('results').classList.remove('stale');
  Object.assign(state, { source, data: null, skill: null, target: null, filter: '', review: false, files: null });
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
    if (chosen().join() !== targets.join()) { setBusy(false); await targetsChanged(); }
  } catch (problem) { if (run === state.run) showProblem(problem); } finally { if (run === state.run) setBusy(false); }
}
function stop() { engine.stop(); }

async function targetsChanged() {
  const none = !chosen().length;
  $('targets-error').textContent = none ? 'Choose at least one platform.' : '';
  // Without a choice there is no result that fits, so the old one cannot be used.
  $('results').classList.toggle('stale', none && !!state.data);
  if (none) { if (state.data) { state.run++; $('results').inert = true; } return; }
  if (!state.data) return;
  const run = ++state.run;
  // What is shown belongs to the former choice, so it cannot be used until the new one is there.
  $('results').setAttribute('aria-busy', 'true');
  $('results').inert = true;
  if ($('updating')) $('updating').textContent = 'Updating';
  try {
    const data = await engine.run('convert', { targets: chosen() });
    if (run !== state.run) return;
    if (location.hash) remember();
    showResult(data);
  } catch (problem) { if (run === state.run) showProblem(problem); }
  if (run === state.run) $('results').inert = false;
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
  // The name of a folder comes from the repository, and this text is meant for a shell. No way of
  // quoting is right for all of them, so there is a command only if none is needed.
  if (!/^[\w@+:,./-]+$/.test(source)) return null;
  return `npx github:m-ved/skillbridge convert ${source} --targets ${chosen().join(',')}`;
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

/** The first folders, and the others on request. */
function folders({ name, folders: list = [], total = list.length }, at) {
  const make = ({ folder, skills }) => button(`${folder} (${count(skills, 'skill')})`, null, () => open(`${name}/${folder}${at}`)), first = list.slice(0, 6).map(make);
  if (list.length > 6) first.push(button(`Show ${list.length - 6} more (${list.length} of ${total})`, null, event => event.currentTarget.replaceWith(...list.slice(6).map(make), list.length < total ? h('p', { class: 'or' }, `These are ${list.length} of ${total} folders. You can enter any other one above.`) : ''), { class: 'link' }));
  return first;
}

function showProblem({ code, message, data = {} }) {
  state.data = null;
  // A way to go on must not silently lead to another version.
  const at = data.commit ? '@' + data.commit : '';
  const retry = button('Try again', null, () => check(state.source)), example = button('Show the built-in example', null, () => { $('source').value = ''; check(null); });
  const known = {
    stopped: { title: 'Check stopped', text: 'No files were converted. Change the repository or the agents above, or try again.', actions: [retry, example], calm: true },
    'not-found': { title: 'Repository not found', text: `GitHub has no public repository ${data.name}. It may be private, renamed or misspelled. The playground can only read public repositories.`, actions: [example] },
    'no-ref': { title: 'Branch, tag or commit not found', text: message, actions: [example] },
    'no-folder': { title: 'Folder not found', text: `${data.name} has no folder "${data.folder}" at this commit.`, actions: [button('Check the whole repository', null, () => open(data.name + at))] },
    'no-skills': { title: 'No skills found', text: `${message} A skill is a folder with a file named SKILL.md.`, actions: [example] },
    'rate-limit': { title: 'GitHub needs a break', text: `${message} ${data.resetAt ? `You can continue at ${new Date(data.resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Please wait some minutes.'} The command line has no such limit.`, actions: [retry, example], cli: true },
    incomplete: { title: 'Too large to read completely', text: `${message} A part of it could give a wrong result, so nothing was converted. The command line can read it.`, actions: [example], cli: true },
    'too-large': { title: 'Too much for one check', text: `${message}${data.folders?.length ? ' Choose a folder, or enter one above:' : ' Enter a folder of the repository above.'}`, actions: folders(data, at), cli: true },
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
  const { report } = data;
  // What needs attention comes first, and the order of the report after that.
  const needs = skill => skill.outputs.some(o => o.status === 'review');
  state.skills = [...report.skills.filter(needs), ...report.skills.filter(s => !needs(s))];
  if (!state.skills.some(s => s.name === state.skill)) state.skill = state.skills[0]?.name ?? null;
  if (!report.targets.includes(state.target)) state.target = [...(state.skills.find(s => s.name === state.skill)?.outputs ?? [])].sort((a, b) => telling(b) - telling(a))[0]?.target ?? report.targets[0];
  say(`${count(report.summary.skills, 'skill')}, ${count(report.summary.ready + report.summary.review, 'conversion')}: ${report.summary.ready} ready, ${report.summary.review} to review`);
  $('results').removeAttribute('aria-busy');
  $('results').replaceChildren(h('div', { class: 'stack' }, overview(data), h('div', { id: 'detail', class: 'card' })));
  if (state.skill) showDetail(); else $('detail').remove();
}
// A rule that had to move explains best what this is about.
const isRule = change => change.type === 'invocation-policy' || change.type === 'manual-guard';
const telling = output => output.changes.length + output.diagnostics.filter(d => d.severity === 'warning').length + (output.changes.some(c => c.type === 'invocation-policy') ? 20 : output.changes.some(isRule) ? 10 : 0);

function overview({ report, refusal }) {
  const { summary, source, failures } = report, isExample = source.type !== 'github', total = summary.ready + summary.review;
  const heading = isExample ? 'An example: two skills written for Claude Code' : source.repository + (source.path === '.' ? '' : '/' + source.path);
  const origin = isExample ? 'Built into this page. One of them may only run when you ask for it.' : ['Commit ', h('a', { class: 'mono', href: `https://github.com/${source.repository}/tree/${source.commit}` }, source.commit.slice(0, 10)), `, checked in ${state.seconds.toFixed(1)} s`];
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' });
  bar.append(...[['ok', summary.ready], ['warn', summary.review]].filter(([, n]) => n).map(([name, n]) => { const part = h('i', { class: name }); part.style.flex = String(n); return part; }));
  const text = command(), body = h('tbody', {}), amount = h('span', { class: 'muted', 'aria-live': 'polite' }), pills = new Map();
  const box = h('div', { class: 'table', tabindex: 0, role: 'region', 'aria-label': 'Compatibility of each skill' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Skill'), report.targets.map(t => h('th', { scope: 'col' }, label(t))))), body));
  const wide = (...content) => h('tr', { class: 'wide' }, h('td', { colspan: report.targets.length + 1, class: 'muted' }, ...content));
  let marked = null;
  const mark = () => { marked?.setAttribute('aria-pressed', 'false'); marked = pills.get(state.skill + ' ' + state.target) ?? null; marked?.setAttribute('aria-pressed', 'true'); };
  const cue = h('div', { class: 'cue' }, box), shade = () => { cue.classList.toggle('below', box.scrollTop + box.clientHeight < box.scrollHeight - 2); cue.classList.toggle('right', box.scrollLeft + box.clientWidth < box.scrollWidth - 2); };
  const fill = () => {
    const shown = state.skills.filter(s => s.name.includes(state.filter.trim().toLowerCase()) && (!state.review || s.outputs.some(o => o.status === 'review')));
    pills.clear();
    body.replaceChildren(...shown.slice(0, LIMITS.shownSkills).map(skill => h('tr', {}, h('th', { scope: 'row', title: skill.path }, skill.name), skill.outputs.map(output => {
      const found = warnings(skill, output), ok = output.status === 'ready', status = ok ? 'Ready' : `${found} to review`;
      const pill = button([h('span', { class: 'agent' }, label(output.target)), status], ok ? 'check' : 'alert', () => select(skill.name, output.target), { class: `pill ${ok ? 'ok' : 'warn'}`, 'aria-pressed': 'false', 'aria-label': `${skill.name} for ${label(output.target)}: ${status}` });
      pills.set(skill.name + ' ' + output.target, pill);
      return h('td', {}, pill);
    }))));
    if (shown.length > LIMITS.shownSkills) body.append(wide(`And ${count(shown.length - LIMITS.shownSkills, 'more skill')}. Use the search field to find one.`));
    if (!shown.length) body.append(wide('No skill matches.'));
    amount.textContent = shown.length === state.skills.length ? count(shown.length, 'skill') : `${shown.length} of ${count(state.skills.length, 'skill')}`;
    mark();
    shade();
  };
  // Shades show that there is more in a direction.
  box.addEventListener('scroll', shade, { passive: true });
  new ResizeObserver(shade).observe(box);
  fill();
  state.mark = mark;
  state.toTable = () => { const pill = pills.get(state.skill + ' ' + state.target); (pill ?? box).focus(); };
  const tools = report.skills.length > 6 && h('div', { class: 'tools' }, h('input', { type: 'search', value: state.filter, placeholder: 'Find a skill', 'aria-label': 'Find a skill', oninput: event => { state.filter = event.target.value; fill(); } }), summary.review > 0 && h('label', {}, h('input', { type: 'checkbox', checked: state.review, onchange: event => { state.review = event.target.checked; fill(); } }), 'Needs review only'), amount);
  return h('div', { class: 'card' },
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', {}, heading), h('p', { class: 'muted' }, origin),
        h('p', { class: 'counts' }, h('span', {}, `${count(summary.skills, 'skill')} × ${count(report.targets.length, 'platform')} = `, h('b', {}, count(total, 'conversion'))), h('span', { class: 'dot ok' }, icon('check'), `${summary.ready} ready`), summary.review > 0 && h('span', { class: 'dot warn' }, icon('alert'), `${summary.review} to review`), summary.failed > 0 && h('span', { class: 'dot bad' }, icon('alert'), `${count(summary.failed, 'skill')} not converted`), h('span', { id: 'updating', class: 'muted' }))),
      h('div', { class: 'actions' }, total > 0 && !refusal && button('Download all (ZIP)', 'download', event => download(event.currentTarget)), text && button('Copy command', 'copy', event => copy(text, event.currentTarget)), !isExample && button('Copy link', 'link', event => copy(location.href, event.currentTarget)))),
    bar, tools, total > 0 && cue,
    refusal && note('alert', `There is no ZIP for this result. ${clip(refusal.message)}${refusal.code === 'output' ? ' Choose fewer agents or a smaller folder.' : ''}`),
    failures.length > 0 && h('div', { class: 'detail-body' }, h('h3', {}, 'Not converted'), h('ul', { class: 'notes' }, failures.slice(0, 50).map(f => h('li', { class: 'warn' }, icon('alert'), h('p', {}, clip(f.error), h('small', {}, clip(f.path))))), failures.length > 50 && h('li', {}, h('span', {}), h('p', {}, `And ${failures.length - 50} more. The report in the ZIP has all of them.`)))),
    note('shield', 'Ready means that no known problem was found, not that a skill is safe. Read it before you give it to an agent.'));
}
const note = (name, text) => h('p', { class: 'caution' }, icon(name), h('span', {}, text));

/** Show one skill for one agent. Whoever chose it in the table is taken there, also without a mouse. */
function select(skill, target, { from = 'table' } = {}) {
  Object.assign(state, { skill, target });
  state.mark();
  showDetail();
  if (from === 'table') { $('detail').scrollIntoView({ block: 'start' }); $('detail').querySelector('h2').focus({ preventScroll: true }); } else $('detail').querySelector('.tabs [aria-pressed="true"]').focus();
}

const CHANGES = {
  'tool-renamed': c => `The tool ${c.from} is called ${c.to} there${c.count > 1 ? ` (${c.count} places)` : ''}.`,
  'command-disarmed': c => `Text that the agent would run while loading stays text (${count(c.count, 'place')}).`,
  'license-added': c => `The license was copied along, from ${c.detail}.`,
  'invocation-policy': c => `"Only when I ask" is kept. The setting moved to ${c.detail}, where ${label(state.target)} reads it.`,
  'manual-guard': c => `"Only when I ask" is kept as a written rule, in the ${c.detail}, because ${label(state.target)} has no sure setting for it.`
};

/** The places of a finding: lines of the comparison below, or files on GitHub. */
function places({ locations = [] }, own, base, compared) {
  if (!locations.length) return null;
  const { source } = state.data.report;
  const place = text => {
    const [, file, line] = /^(.*?)(?::(\d+))?$/s.exec(text);
    const onGitHub = () => source.type !== 'github' || !own.has(file) ? clip(text, 160) : h('a', { href: `https://github.com/${source.repository}/blob/${source.commit}/${(base + file).split('/').map(encodeURIComponent).join('/')}${line ? `?plain=1#L${line}` : ''}` }, clip(text, 160));
    // A line that is too far down to be shown here can still be read there.
    if (file === 'SKILL.md' && line && compared) return button(text, null, async event => { const element = event.currentTarget; if (await goTo(Number(line))) return; const other = onGitHub(); element.replaceWith(other); other.focus?.(); say('This line is not shown here. It is linked to GitHub.'); }, { class: 'link' });
    return onGitHub();
  };
  return h('small', {}, locations.slice(0, 6).flatMap((text, i) => [i ? ', ' : null, place(text)]), locations.length > 6 && `, and ${locations.length - 6} more`);
}
/** Show a line of the original SKILL.md in the comparison, if it is there. */
async function goTo(line) {
  state.whole = true;
  await compare($('files'));
  const row = $('files')?.querySelector(`tr[id="line-${line}"]`);
  if (!row) return false;
  $('files').querySelector('.found')?.classList.remove('found');
  row.classList.add('found');
  row.scrollIntoView({ block: 'center' });
  row.tabIndex = -1;
  row.focus({ preventScroll: true });
  return true;
}

function findings(skill, output) {
  const found = [...output.diagnostics, ...skill.diagnostics], of = severity => found.filter(d => d.severity === severity);
  const own = new Set(skill.sourceFiles.map(f => f.path)), base = skill.path === '.' ? '' : skill.path + '/', compared = output.files.some(f => f.path === 'SKILL.md' && f.origin !== 'copied');
  // A message about a setting does not always name it.
  const field = d => /^field:([\w-]+)$/.exec(d.code)?.[1];
  const item = (name, shape, d) => h('li', { class: name, title: d.code }, icon(shape), h('p', {}, field(d) && !d.message.includes(field(d)) && [h('code', {}, field(d)), ': '], clip(d.message), places(d, own, base, compared)));
  const kept = [...output.changes].sort((a, b) => isRule(b) - isRule(a)).map(c => () => h('li', { class: 'ok' }, icon('check'), h('p', {}, CHANGES[c.type]?.(c) ?? c.type)));
  // Scripts and permissions matter to everybody, the rest to those who want to know exactly.
  const weight = d => d.code === 'bundled-code' ? 0 : d.code === 'field:allowed-tools' ? 1 : 2, minor = of('info').sort((a, b) => weight(a) - weight(b)).map(d => () => item('info', 'info', d));
  // Rows are made when they are shown, because a repository decides how many there are.
  const rows = makers => {
    const list = h('ul', { class: 'notes' }), more = () => { list.append(...makers.splice(0, LIMITS.findings).map(make => make())); if (makers.length) list.append(h('li', {}, h('span', {}), button(`Show ${Math.min(makers.length, LIMITS.findings)} more of ${makers.length}`, null, event => { event.currentTarget.closest('li').remove(); more(); }, { class: 'link' }))); };
    more();
    return list;
  };
  const group = (title, makers, name = '') => makers.length > 0 && h('div', { class: `group ${name}` }, h('h4', {}, title), rows(makers));
  const rest = minor.splice(3), smaller = rest.length > 0 && h('details', { ontoggle: event => { const box = event.currentTarget; if (box.open && !box.querySelector('ul')) box.append(rows(rest)); } }, h('summary', {}, `Show ${count(rest.length, 'smaller detail')}`));
  const groups = [group('Needs your review', of('warning').map(d => () => item('warn', 'alert', d)), 'attention'), group('Kept and adapted', kept), group('Good to know', minor), smaller].filter(Boolean);
  return groups.length ? groups : [h('p', { class: 'muted' }, 'Nothing has to change. The skill is copied as it is.')];
}

async function showDetail() {
  const { report } = state.data, skill = report.skills.find(s => s.name === state.skill), output = skill.outputs.find(o => o.target === state.target), { platform } = skill.detected;
  const tabs = h('div', { class: 'segmented tabs', role: 'group', 'aria-label': 'Agent' }, skill.outputs.map(o => { const found = o.status === 'review' ? warnings(skill, o) : 0; return button([label(o.target), found > 0 && h('span', { class: 'badge', 'aria-hidden': 'true' }, found)], null, () => select(skill.name, o.target, { from: 'tabs' }), { 'aria-pressed': String(o.target === state.target), 'aria-label': found ? `${label(o.target)}, ${found} to review` : undefined }); }));
  const files = h('section', { id: 'files' }, h('p', { class: 'muted' }, 'Comparing'));
  $('detail').replaceChildren(
    h('div', { class: 'section-head' },
      h('div', {}, h('h2', { tabindex: -1 }, skill.name), h('p', { class: 'facts' }, h('span', {}, platform === 'universal' ? 'Cross-agent skill' : `Written for ${platform ? label(platform) : 'several agents'}`), h('span', {}, skill.license.id ? `License ${clip(String(skill.license.id), 60)}` : 'No license found'), h('span', {}, 'Goes into ', h('code', {}, `${PLATFORMS[state.target].skillDirs.project}/${skill.name}`)), skill.license.restricted && h('span', { class: 'dot warn' }, icon('alert'), 'License may not allow sharing'))),
      h('div', { class: 'side' }, h('div', { class: 'scroll-x' }, tabs), report.skills.length > 3 && button('Back to all skills', null, () => state.toTable(), { class: 'link' }))),
    h('div', { class: 'detail-body' }, h('section', {}, h('h3', {}, `Changes for ${label(state.target)}`), findings(skill, output)), files));
  await compare(files);
}

/** Get the differences of what is chosen now, unless they are here already. */
async function compare(place) {
  if (!place || !state.data) return;
  const { run, skill, target, whole } = state, key = [run, skill, target, whole].join(' '), current = () => key === [state.run, state.skill, state.target, state.whole].join(' ') && place.isConnected;
  try {
    if (state.files?.key !== key) { const list = await engine.run('compare', { targets: state.data.report.targets, skill, target, whole }); if (!current()) return; state.files = { key, list }; }
    place.replaceChildren(...compared(state.files.list));
  } catch (problem) { if (current()) place.replaceChildren(h('p', { class: 'muted' }, `The files could not be compared: ${clip(problem.message)}`)); }
}

function compared(list) {
  const changed = list.filter(f => f.origin !== 'copied'), copied = list.filter(f => f.origin === 'copied'), skill = state.data.report.skills.find(s => s.name === state.skill), beside = state.split && !narrow.matches;
  // Only this part is drawn again, and the control that was used keeps the focus.
  const choice = (name, options, extra = '') => h('div', { class: `segmented ${extra}`, role: 'group', 'aria-label': name }, options.map(([text, on, set]) => button(text, null, async () => { set(); await compare($('files')); [...($('files')?.querySelectorAll('.segmented button') ?? [])].find(b => b.textContent === text)?.focus(); }, { 'aria-pressed': String(on) })));
  return [
    h('div', { class: 'files-head' }, h('h3', {}, 'Before and after'),
      h('div', { class: 'actions' },
        changed.length > 0 && choice('How much', [['Changes', !state.whole, () => { state.whole = false; }], ['Whole file', state.whole, () => { state.whole = true; }]]),
        changed.length > 0 && choice('Layout', [['Unified', !state.split, () => { state.split = false; }], ['Side by side', state.split, () => { state.split = true; }]], 'layout'),
        button(`Download for ${label(state.target)}`, 'download', event => download(event.currentTarget, state.skill, state.target), { 'aria-label': `Download ${state.skill} for ${label(state.target)}` }))),
    skill.dependsOn.length > 0 && h('p', { class: 'needs' }, icon('info'), h('span', {}, `This skill uses ${clip(skill.dependsOn.join(', '), 200)}. The download for one skill does not contain ${skill.dependsOn.length === 1 ? 'it' : 'them'}. "Download all" has every skill that was converted.`)),
    ...changed.map(f => h('article', { class: 'file' }, h('header', {}, h('span', { class: 'mono' }, f.path), h('span', { class: 'muted' }, f.origin === 'generated' ? 'New file' : 'Changed')), h('div', { class: `diff${beside && f.origin !== 'generated' ? ' split' : ''}`, tabindex: 0, role: 'region', 'aria-label': `Changes in ${f.path}` }, beside && f.origin !== 'generated' ? split(f) : unified(f)), f.hidden > 0 && h('p', { class: 'caution' }, icon('info'), h('span', {}, `${count(f.hidden, 'more line')} not shown. The download has the complete file.`)))),
    copied.length > 0 && h('p', { class: 'untouched' }, `Copied without a change: ${clip(copied.slice(0, 12).map(f => f.path).join(', '))}${copied.length > 12 ? `, and ${copied.length - 12} more` : ''}.`)
  ].filter(Boolean);
}
const kind = { '+': 'add', '-': 'del', ' ': '' }, spoken = { '+': 'added', '-': 'removed' };
const gap = (row, columns) => h('tr', { class: 'gap' }, h('td', { colspan: columns }, `Line ${row.after}`));

// Only the first file of a comparison has lines that findings point to.
function unified({ rows, path }) {
  const name = row => path === 'SKILL.md' && row.before ? `line-${row.before}` : null;
  return h('table', {}, h('tbody', {}, rows.map(row => row.sign === '@' ? gap(row, 4) : h('tr', { id: name(row) }, h('td', { class: 'n' }, row.before ?? ''), h('td', { class: 'n' }, row.after ?? ''), h('td', { class: `s ${kind[row.sign]}` }, row.sign, spoken[row.sign] && h('span', { class: 'sr-only' }, spoken[row.sign])), h('td', { class: kind[row.sign] }, row.text)))));
}
function split({ rows, path }) {
  const pair = (left, right) => { const row = both(left, right); if (path === 'SKILL.md' && left?.before) row.id = `line-${left.before}`; return row; };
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
function both(left, right) {
  const side = (row, number) => row ? [h('td', { class: 'n' }, row[number]), h('td', { class: `s ${kind[row.sign]}` }, row.sign, spoken[row.sign] && h('span', { class: 'sr-only' }, spoken[row.sign])), h('td', { class: kind[row.sign] }, row.text)] : [h('td', { class: 'n none' }), h('td', { class: 's none' }), h('td', { class: 'none' })];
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
  } catch (problem) { element.replaceChildren(icon('alert'), 'Failed'); say(problem.message); element.parentElement.querySelector('.field-error')?.remove(); element.parentElement.append(h('p', { class: 'field-error' }, clip(problem.message))); }
  setTimeout(() => element.replaceChildren(...before), 1800);
}

narrow.addEventListener('change', () => compare($('files')));
const prefilled = recall();
buildForm();
if (prefilled) {
  $('results').replaceChildren(h('div', { class: 'card message calm' }, icon('info'), h('div', {}, h('h2', {}, 'Ready to check'), h('p', {}, 'This link filled in the form. Nothing has been loaded yet.'), h('div', { class: 'actions' }, button('Analyse & Convert', null, () => $('form').requestSubmit())))));
} else {
  check(null, { quietly: true });
}
window.addEventListener('hashchange', () => { if (location.hash.includes('source=')) location.reload(); });
