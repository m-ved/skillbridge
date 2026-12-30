// The playground in a real browser: the same results as the command line, and a
// page that copes with whatever a repository contains. GitHub is played by a
// local Git repository, so nothing leaves this computer.
//
// Needs Chrome, Chromium or Edge and Node.js 22, and is skipped without them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { convert, TARGETS, writeExport } from '../src/index.js';
import { build } from '../scripts/playground/build.js';
import { fakeGitHub, findBrowser, openBrowser } from '../scripts/playground/chrome.js';
import { serve } from '../scripts/playground/serve.js';
import { ROOT, skillText, unzip, workspace, write } from './helpers.js';

const skip = !findBrowser() ? 'needs Chrome, Chromium or Edge' : typeof WebSocket === 'undefined' ? 'needs Node.js 22' : false;
let browser, site, folder, starting = null;
// Started by the first test that needs it. Node.js does not always clean up after a file whose tests are all filtered out.
const start = () => starting ??= (async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-site-'));
  await build(path.join(folder, 'dist'));
  // One after the other, so that each is known here, and is closed below, also if the next one fails.
  site = await serve(path.join(folder, 'dist'));
  browser = await openBrowser();
})();
after(async () => {
  try { await browser?.close(); } finally {
    try { await site?.close(); } finally { if (folder) await fs.rm(folder, { recursive: true, force: true }); }
  }
});

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();
async function repository(t, files, prepare = () => {}) {
  const dir = await write(path.join(await workspace(t), 'repo'), files);
  await fs.mkdir(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  await prepare(dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  return { dir, options: { git: { url: pathToFileURL(dir).href, protocol: 'file' } } };
}
/** Open the page, enter a source, and wait for an answer. */
async function visit(source, github, options = {}) {
  await start();
  const page = await browser.page(site.url, { github, ...options });
  await page.until(`document.querySelector('#detail .file')`);
  if (source !== null) await enter(page, source);
  return page;
}
async function enter(page, source, done = `!document.querySelector('.working') && !document.querySelector('#go').classList.contains('stop')`) {
  await page.run(`document.getElementById('source').value = ${JSON.stringify(source)}; document.getElementById('form').requestSubmit()`);
  await page.until(done);
}
const text = (page, selector) => page.run(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`);
const press = (page, label) => page.run(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(label)}); if (!b) throw new Error('No button ' + ${JSON.stringify(label)}); b.click(); })()`);
const clean = page => { assert.deepEqual(page.problems, []); assert.deepEqual(page.outside, []); };

// ---- The same as the command line

/** Run the engine of the page as the page does, and bring the report and the ZIP here. */
async function inBrowser(page, source, targets) {
  const { report, archive } = await page.run(`(async () => {
    const { Engine } = await import('./engine/client.js'), engine = new Engine();
    const { report } = await engine.run('open', ${JSON.stringify({ source, targets })}), bytes = new Uint8Array(await engine.run('zip', { targets: report.targets }));
    engine.stop();
    let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { report: JSON.stringify(report), archive: btoa(text) };
  })()`);
  return { report, files: unzip(Buffer.from(archive, 'base64')) };
}
async function assertSame(t, page, source, options, targets, skills) {
  const [web, cli] = await Promise.all([inBrowser(page, source, targets), convert(source, { ...options, targets })]);
  assert.equal(web.report, JSON.stringify(cli.report), 'the report');
  if (skills) assert.deepEqual([cli.report.summary.skills, cli.report.summary.failed], skills, `${source} has to test what it is meant to test`);
  const dir = await writeExport(cli, path.join(await workspace(t), 'out')), names = (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/'));
  assert.deepEqual([...web.files.keys()].sort(), names.sort());
  for (const [name, { content, mode }] of web.files) {
    assert.ok(content.equals(await fs.readFile(path.join(dir, name))), name);
    if (process.platform !== 'win32') assert.equal(mode & 0o777, (await fs.stat(path.join(dir, name))).mode & 0o777, name);
  }
  return names.length;
}

test('browser and command line give the same report and the same files, byte for byte', { skip }, async t => {
  // Every example and fixture of the project, as repositories.
  const sources = { 'x/release-kit': 'examples/claude-code/release-kit', 'x/review-gate': 'examples/claude-code/review-gate', 'x/review-loop': 'examples/cursor/review-loop', 'x/flow-kit': 'test/fixtures/flow-kit', 'x/pilot': 'test/fixtures/pilot/source' }, made = {};
  for (const [name, from] of Object.entries(sources)) made[name] = await repository(t, {}, dir => fs.cp(path.join(ROOT, from), dir, { recursive: true }));
  const page = await visit(null, fakeGitHub(Object.fromEntries(Object.entries(made).map(([name, { dir }]) => [name, dir]))));
  let files = 0;
  for (const [name, { options }] of Object.entries(made)) files += await assertSame(t, page, name, options, [...TARGETS]);
  assert.ok(files > 150, String(files));
  clean(page);
});

test('they also agree on what is difficult: refs, folders, licenses, odd texts, links and broken skills', { skip }, async t => {
  const { dir, options } = await repository(t, {
    LICENSE: 'All rights reserved', '.claude-plugin/plugin.json': '{"name":"kit"}',
    'skills/a/SKILL.md': skillText('Use AskUserQuestion. Then run /b and !`date` with $ARGUMENTS.\r\n\ufeffünï 🚀 \u202e hidden', 'disable-model-invocation: true\nallowed-tools: Bash', 'a'), 'skills/a/run.sh': '#!/bin/sh\necho', 'skills/a/raw.bin': Buffer.from([0, 255, 10, 13, 0]), 'skills/a/ü b/#%20.md': 'odd', 'skills/a/.env': 'TOKEN=x',
    'skills/b/SKILL.md': skillText('fine', 'version: 1.0', 'b'), 'skills/broken/SKILL.md': 'no frontmatter', 'skills/linked/SKILL.md': skillText('x', '', 'linked'), 'skills/yaml/SKILL.md': '---\nname: [\n---\n', 'other/SKILL.md': skillText('x', '', 'other'),
    ...(process.platform !== 'win32' && { 'skills/named/SKILL.md': skillText('x', '', 'named'), 'skills/named/what?.md': 'x' })
  }, async dir => { if (process.platform !== 'win32') await fs.symlink('../../LICENSE', path.join(dir, 'skills/linked/link')); });
  git(dir, 'tag', 'v1.2');
  git(dir, 'branch', 'feature/x');
  git(dir, 'config', 'uploadpack.allowReachableSHA1InWant', 'true');
  const page = await visit(null, fakeGitHub({ 'o/r': dir })), commit = git(dir, 'rev-parse', 'HEAD');
  const refused = process.platform === 'win32' ? 2 : 4, good = process.platform === 'win32' ? 3 : 2;
  for (const [source, skills] of [['o/r', [good + 1, refused]], ['o/r/skills', [good, refused]], ['o/r/skills/a@v1.2', [1, 0]], ['o/r@feature/x', [good + 1, refused]], [`o/r/skills@${commit}`, [good, refused]], ['https://github.com/o/r/tree/main/skills', [good, refused]]]) await assertSame(t, page, source, options, ['codex', 'cursor', 'opencode', 'universal'], skills);
  clean(page);
});

// ---- The page

test('the first visit shows an example without any network, and tells the main story', { skip }, async () => {
  const github = fakeGitHub({}), page = await visit(null, github);
  assert.match(await text(page, '#results h2'), /example/i);
  assert.equal((await text(page, '.counts')).replace(/\s+/g, ' ').trim(), '2 skills × 3 platforms = 6 conversions 5 ready 1 to review');
  assert.equal(await text(page, '#go'), 'Analyse & Convert');
  assert.match(await text(page, '#detail .notes'), /Only when I ask" is kept.*agents\/openai\.yaml/);
  assert.deepEqual(await page.run(`[document.getElementById('source').value, document.querySelector('#examples [aria-pressed=true]').innerText]`), ['', 'Release kit'], 'the field is free, and it is clear what is shown');
  assert.match(await text(page, '#detail'), /allow_implicit_invocation: false/);
  assert.deepEqual(github.requests, []);
  assert.equal(await page.run('location.hash'), '');
  clean(page);
});

test('checking a repository: overview, details, other agents, both layouts, and the command', { skip }, async t => {
  const { dir } = await repository(t, Object.fromEntries(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'].map((name, i) => [`skills/${name}/SKILL.md`, skillText(i ? 'Use AskUserQuestion.' : 'Look into .cursor/rules. Use AskUserQuestion.', i ? '' : 'disable-model-invocation: true', name)]).concat([['skills/alpha/more.md', 'See .cursor/rules'], ['LICENSE', 'MIT']])));
  const page = await visit('o/r/skills@main', fakeGitHub({ 'o/r': dir })), rows = () => page.run(`document.querySelectorAll('tbody th[scope=row]').length`);
  assert.equal(await text(page, '#results h2'), 'o/r/skills');
  assert.equal(await rows(), 7);
  assert.equal(await page.run(`document.querySelector('#results a').getAttribute('href')`), `https://github.com/o/r/tree/${git(dir, 'rev-parse', 'HEAD')}`);
  assert.equal(await page.run(`document.querySelectorAll('thead th').length`), 4);

  // What needs a review comes first, although it is the last by name.
  assert.deepEqual(await page.run(`[...document.querySelectorAll('tbody tr:first-child th, #detail h2')].map(e => e.innerText)`), ['alpha', 'alpha']);
  // A finding in SKILL.md leads to its line in the comparison, one in another file to GitHub.
  await page.run(`document.querySelector('#detail .attention button.link').click()`);
  await page.until(`document.activeElement.matches('tr.found') && document.activeElement.innerText.includes('.cursor/rules')`);
  await press(page, 'Changes');
  assert.match(await page.run(`document.querySelector('#detail .attention a').href`), new RegExp(`^https://github\\.com/o/r/blob/${git(dir, 'rev-parse', 'HEAD')}/skills/alpha/more\\.md\\?plain=1#L1$`));

  await page.run(`const s = document.querySelector('input[type=search]'); s.value = 'eta'; s.dispatchEvent(new Event('input'))`);
  assert.equal(await rows(), 3, 'beta, zeta and eta');
  assert.match(await text(page, '.tools'), /3 of 7 skills/);
  await page.run(`const f = document.querySelector('input[type=search]'); f.value = ''; f.dispatchEvent(new Event('input')); document.querySelector('.tools input[type=checkbox]').click()`);
  assert.equal(await rows(), 1, 'only what needs a review');

  // Another choice of agents needs no new download.
  const before = await page.run(`performance.getEntriesByType('resource').length`);
  await page.run(`document.querySelector('input[value=pi]').click()`);
  await page.until(`document.querySelectorAll('thead th').length === 5`);
  assert.deepEqual([await rows(), await page.run(`document.querySelector('.tools input[type=checkbox]').checked`)], [1, true], 'the filter stays, and shows that it is on');
  assert.equal(await page.run(`performance.getEntriesByType('resource').length`), before);
  assert.match(await page.run('location.hash'), /^#source=o%2Fr%2Fskills%40main&targets=.*pi/);

  const focused = `document.activeElement.innerText`;
  await press(page, 'Side by side');
  await page.until(`document.querySelector('.diff.split') && ${focused} === 'Side by side'`);
  assert.ok(await page.run(`document.querySelectorAll('.diff.split .sr-only').length > 0`), 'a screen reader hears what was added');
  await press(page, 'Whole file');
  await page.until(`${focused} === 'Whole file'`);
  // From the table to the skill and back, without a mouse.
  await page.run(`document.querySelector('.tools input[type=checkbox]').click(); document.querySelectorAll('.pill')[5].click()`);
  assert.equal(await page.run(`document.activeElement === document.querySelector('#detail h2')`), true);
  await press(page, 'Back to all skills');
  assert.equal(await page.run(`document.activeElement.getAttribute('aria-pressed') + ' ' + document.activeElement.className`), 'true pill ok');
  await page.run(`navigator.clipboard.writeText = async text => { window.copied = text; }`);
  await press(page, 'Copy command');
  assert.equal(await page.until('window.copied'), `npx github:m-ved/skillbridge convert o/r/skills@${git(dir, 'rev-parse', 'HEAD')} --targets cursor,codex,opencode,pi`);
  clean(page);
});

test('nothing from a hostile repository becomes part of the page', { skip }, async t => {
  const evil = `<img src=x onerror="window.hacked=1"><script>window.hacked=1</script><svg onload="window.hacked=1">`;
  const { dir } = await repository(t, {
    'skills/a/SKILL.md': `---\nname: a\ndescription: ${JSON.stringify(evil)}\nlicense: ${JSON.stringify(evil)}\nmodel: ${JSON.stringify(evil)}\n---\n${evil}\n[x](javascript:window.hacked=1) \u202eesrever\u202c \u200bhidden \x1b[31m\nUse AskUserQuestion. See ../../${'secret'}.md\n`,
    // Names that Windows does not allow. There, the texts have to do.
    ...(process.platform !== 'win32' && { 'skills/unsafe/SKILL.md': skillText('x', '', 'unsafe'), 'skills/unsafe/<img src=x onerror=window.hacked=1>.sh': 'x', 'skills/<svg onload=window.hacked=1>/SKILL.md': 'broken' }),
    "skills/$(touch hacked)';x/SKILL.md": skillText('x', '', 'quoted')
  });
  const page = await visit('o/r', fakeGitHub({ 'o/r': dir }));
  await page.until(`document.querySelector('#detail .file')`);
  assert.equal(await page.run('window.hacked'), undefined);
  assert.equal(await page.run(`document.querySelectorAll('#results img, #results script, #results svg:not(.i), #results a:not([href^="https://github.com/"])').length`), 0);
  const shown = await text(page, '#results');
  assert.match(shown, /<img src=x onerror=/, 'it is shown as text');
  assert.doesNotMatch(await page.run(`document.getElementById('results').textContent`), /[\u202a-\u202e\u200b\x1b]/, 'and signs that hide something are visible');
  assert.match(await page.run(`document.getElementById('results').textContent`), /\\u\{202e\}/);

  // A folder can be named like a command, and every shell reads quotes in another way.
  for (const folder of ["$(touch hacked)';x"]) {
    await enter(page, `o/r/skills/${folder}`);
    await page.until(`document.querySelector('#detail .file, #detail .untouched')`);
    assert.doesNotMatch(await text(page, '#results'), /Copy command/, 'so there is no command for it');
  }
  clean(page);
});

test('the rules for the network hold in the page and in the worker', { skip }, async () => {
  const page = await visit(null), attempt = where => `fetch(${JSON.stringify(where)}).then(() => 'sent', () => 'refused')`;
  // The worker is the real one: it knows the compiler, and has no page.
  assert.deepEqual(await page.inWorker(`[typeof document, typeof Buffer, location.protocol]`), ['undefined', 'function', 'blob:']);
  for (const where of ['https://example.com/x', 'https://api.github.com.example.com/x', 'http://127.0.0.1:9/x', site.url]) {
    assert.equal(await page.run(attempt(where)), 'refused', where);
    assert.equal(await page.inWorker(attempt(where)), 'refused', `worker: ${where}`);
  }
  assert.equal(page.outside.length, 0, 'the browser refused before anything was sent');
  // What is allowed gets out, or the test would prove nothing.
  await page.inWorker(attempt('https://api.github.com/x'));
  assert.deepEqual(page.outside, ['https://api.github.com/x']);
  assert.match(await page.run(`(() => { try { document.body.innerHTML = '<b>x</b>'; return 'allowed'; } catch (e) { return e.message; } })()`), /TrustedHTML/);
  assert.match(await page.run(`(() => { try { new Worker('engine/worker.js'); return 'allowed'; } catch (e) { return e.message; } })()`), /TrustedScriptURL/);
});

test('progress is shown, and Stop ends the work at once', { skip }, async t => {
  const { dir } = await repository(t, Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`s${i}/SKILL.md`, skillText('x', '', `s${i}`)])));
  const github = fakeGitHub({ 'o/r': dir }, ({ kind }) => kind === 'file' ? { wait: 250 } : null), page = await visit(null, github);
  await enter(page, 'o/r', `document.querySelector('.working p')?.innerText.includes(' of 40 files')`);
  assert.match(await text(page, '.working [aria-current]'), /Get the skills/);
  assert.equal(await text(page, '#go'), 'Stop');
  await press(page, 'Stop');
  await page.until(`document.querySelector('.message.calm h2')?.innerText === 'Check stopped'`);
  const asked = github.requests.length;
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.ok(github.requests.length - asked <= 16, 'only what was under way still arrives');
  await press(page, 'Show the built-in example');
  await page.until(`document.querySelector('#detail .file')`);
  clean(page);
});

test('every problem has an explanation and a way to go on', { skip }, async t => {
  const { dir } = await repository(t, { 'one/a/SKILL.md': skillText('x', '', 'a'), 'two/a/SKILL.md': skillText('y', '', 'a'), 'empty/readme.md': 'x' });
  let change = null;
  const page = await visit(null, fakeGitHub({ 'o/r': dir }, request => change?.(request))), shown = () => text(page, '.message');
  const cases = [
    ['nobody/nothing', null, /not found.*may be private/is, 'Show the built-in example'],
    ['o/r@nope', null, /no branch, tag or commit "nope"/i, 'Show the built-in example'],
    ['o/r/missing', null, /no folder "missing"/i, 'Check the whole repository'],
    ['o/r/empty', null, /SKILL\.md/, 'Show the built-in example'],
    ['o/r', null, /occurs more than once.*one\/a, two\/a/is, null],
    ['o/r', ({ kind }) => kind === 'commit' && { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': Math.floor(Date.now() / 1000) + 900 }, body: '{}' }, /needs a break.*continue at \d.*npx github:m-ved\/skillbridge convert o\/r/is, 'Try again'],
    ['o/r', ({ kind }) => kind === 'tree' && { truncated: true }, /too large to read completely.*npx/is, 'Show the built-in example'],
    ['o/r', ({ kind }) => kind === 'commit' && { status: 'fail' }, /could not be read/i, 'Try again'],
    ['o/r/one', ({ kind }) => kind === 'file' && { status: 200, body: 'something else' }, /did not match/i, 'Try again']
  ];
  for (const [source, answer, expected, action] of cases) {
    change = answer;
    await enter(page, source);
    assert.match(await shown(), expected, source);
    if (action) assert.ok((await shown()).includes(action), `${source}: ${action}`);
    assert.equal(await page.run(`document.querySelector('#detail')`), null, 'no old result is left');
  }
  change = null;
  await press(page, 'Try again');
  await page.until(`document.querySelector('#detail .file, #detail .untouched')`);
  for (const wrong of ['', 'hello', 'https://gitlab.com/o/r', 'o/r/../x']) {
    await enter(page, wrong, `document.getElementById('source-error').innerText !== ''`);
    assert.equal(await page.run(`document.getElementById('source').getAttribute('aria-invalid')`), 'true', wrong);
    await page.run(`document.getElementById('source').dispatchEvent(new Event('input'))`);
  }
  clean(page);
});

test('what takes too long is ended, and the page stays usable', { skip }, async t => {
  const { dir } = await repository(t, { 'a/SKILL.md': skillText('x', '', 'a') }), page = await visit(null, fakeGitHub({ 'o/r': dir }, ({ kind }) => kind === 'file' ? { wait: 5000 } : null));
  const result = await page.run(`(async () => { const { Engine } = await import('./engine/client.js'), engine = new Engine(), started = performance.now(); try { await engine.run('open', { source: 'o/r', targets: ['codex'] }, { limit: 400 }); return 'finished'; } catch (e) { return e.code + ' ' + (performance.now() - started < 2500); } })()`);
  assert.equal(result, 'timeout true');
  assert.equal(await page.run(`document.querySelectorAll('.pill').length`), 6);
  clean(page);
});

test('the page never shows or packs another choice than the one that is made', { skip }, async t => {
  const { dir } = await repository(t, { 'a/SKILL.md': skillText('Use AskUserQuestion.', '', 'a') }), page = await visit(null, fakeGitHub({ 'o/r': dir }, ({ kind }) => kind === 'file' ? { wait: 400 } : null));
  const heads = `[...document.querySelectorAll('thead th')].map(th => th.innerText).join()`;
  // Another agent is chosen while the repository is still on its way.
  await enter(page, 'o/r', `document.querySelector('.working')`);
  await page.run(`document.querySelector('input[value=pi]').click(); document.querySelector('input[value=cursor]').click()`);
  await page.until(`${heads} === 'Skill,Codex,OpenCode,Pi'`);
  await page.until(`document.getElementById('go').innerText === 'Analyse & Convert' && !document.getElementById('results').inert`);
  // All and none. Without a choice nothing can be started, and the old result cannot be used.
  const chosen = `document.querySelectorAll('input[name=target]:checked').length`, inert = `document.getElementById('results').inert`;
  await press(page, 'Clear all');
  assert.deepEqual(await page.run(`[${chosen}, ${inert}, document.getElementById('targets-error').innerText]`), [0, true, 'Choose at least one platform.']);
  await page.run(`document.getElementById('form').requestSubmit(); document.querySelectorAll('#examples button')[0].click()`);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(await page.run(`[${inert}, document.getElementById('go').innerText]`), [true, 'Analyse & Convert']);
  await press(page, 'Select all');
  await page.until(`document.querySelectorAll('thead th').length === ${TARGETS.length + 1} && !${inert}`);
  assert.deepEqual(await page.run(`[${chosen}, document.getElementById('targets-error').innerText]`), [TARGETS.length, '']);
  assert.match(await text(page, '.counts'), new RegExp(`1 skill × ${TARGETS.length} platforms = ${TARGETS.length} conversions`));
  // The last choice can also be taken away by itself, and given back.
  await press(page, 'Clear all');
  await page.run(`document.querySelector('input[value=pi]').click()`);
  await page.until(`${heads} === 'Skill,Pi' && !${inert}`);
  assert.match(await text(page, '.counts'), /1 skill × 1 platform = 1 conversion\s/);
  // Smaller details are made when somebody opens them.
  assert.equal(await page.run(`document.querySelectorAll('details .notes li').length`), 0);
  await page.run(`document.querySelector('#examples button').click()`);
  await page.until(`document.querySelector('#detail details')`);
  for (let i = 0; i < 3; i++) { await page.run(`document.querySelector('#detail summary').click()`); await new Promise(resolve => setTimeout(resolve, 60)); }
  assert.equal(await page.run(`document.querySelectorAll('#detail details ul').length`), 1, 'and only once');
  // While a new choice is worked on, the old result cannot be downloaded.
  assert.equal(await page.run(`document.querySelector('input[value=codex]').click(); document.getElementById('results').inert`), true);
  await page.until(`!document.getElementById('results').inert`);
  // A control that is gone when its work is done.
  await page.run(`[...document.querySelectorAll('button')].find(b => b.innerText === 'Whole file').click(); document.querySelector('#examples button').click()`);
  await page.until(`/example/i.test(document.querySelector('#results h2')?.innerText) && document.querySelector('#detail .file')`);
  // Several tasks at once each get the answer to their own question.
  const answers = await page.run(`(async () => {
    const { Engine } = await import('./engine/client.js'), engine = new Engine();
    await engine.run('open', { source: null, targets: ['codex'] });
    const [zip, , files] = await Promise.all([engine.run('zip', { targets: ['codex'] }), engine.run('convert', { targets: ['pi', 'cursor'] }), engine.run('compare', { targets: ['codex'], skill: 'ship-release', target: 'codex' })]);
    engine.stop();
    const text = new TextDecoder('latin1').decode(zip);
    return [text.includes('codex/ship-release/SKILL.md'), /pi\\/ship|cursor\\/ship/.test(text), files.some(f => f.path === 'agents/openai.yaml')];
  })()`);
  assert.deepEqual(answers, [true, false, true]);
  clean(page);
});

test('a page full of skills, long lines and long messages stays quick', { skip }, async t => {
  const files = Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`s/n${i}/SKILL.md`, skillText('x', '', `n${i}`)]));
  files['s/long/SKILL.md'] = skillText(Array.from({ length: 1500 }, (_, i) => `See ~/.claude/${'x'.repeat(150)}${i}/ and AskUserQuestion ${'y'.repeat(400)}`).join('\n'), '', 'long');
  const { dir } = await repository(t, files), page = await visit('o/r', fakeGitHub({ 'o/r': dir }));
  assert.equal(await page.run(`document.querySelectorAll('tbody th[scope=row]').length`), 200);
  assert.match(await text(page, 'tbody tr:last-child'), /And 31 more skills/);
  const longest = await page.run(`(async () => { let worst = 0, last = performance.now(); const timer = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 10); const s = document.querySelector('input[type=search]'); s.value = 'long'; s.dispatchEvent(new Event('input')); document.querySelector('.pill').click(); await new Promise(r => setTimeout(r, 2500)); clearInterval(timer); return worst; })()`);
  await page.until(`document.querySelector('#detail h2').innerText === 'long' && document.querySelector('#detail .file')`);
  assert.ok(longest < 1500, `the page stood still for ${Math.round(longest)} ms`);
  assert.match(await text(page, '#detail .file .caution'), /more lines not shown/);
  // A finding far down in the file, where the comparison has ended.
  await page.run(`(() => { const b = [...document.querySelectorAll('.notes button.link')].find(b => Number(b.innerText.split(':')[1]) > 5) ; if (b) b.click(); })()`);
  assert.ok(await page.run(`document.querySelectorAll('#detail .notes li').length`) < 120);
  assert.ok(await page.run(`Math.max(...[...document.querySelectorAll('.notes p')].map(p => p.innerText.length)) < 2000`));
  clean(page);
});

test('a way out of a problem leads to the same version', { skip }, async t => {
  const { dir } = await repository(t, Object.fromEntries(['a', 'b'].flatMap(n => [[`${n}/s/SKILL.md`, skillText('old', '', `s${n}`)], [`${n}/s/data.txt`, 'x'.repeat(20 * 1024 * 1024)]])));
  git(dir, 'tag', 'v1');
  await write(dir, { 'a/s/SKILL.md': skillText('new', '', 'sa') });
  git(dir, 'commit', '-qam', 'two');
  const github = fakeGitHub({ 'o/r': dir }), page = await visit('o/r/missing@v1', github), asked = () => github.requests.filter(r => r.kind === 'commit').map(r => r.url.split('/').pop());
  await press(page, 'Check the whole repository');
  await page.until(`document.querySelector('.message h2')?.innerText === 'Too much for one check'`);
  assert.match(await text(page, '.message'), /a \(1 skill\)/);
  await press(page, 'a (1 skill)');
  await page.until(`document.querySelector('#detail .file, #detail .untouched')`);
  const commit = git(dir, 'rev-parse', 'v1');
  assert.deepEqual(asked(), ['v1', commit, commit]);
  assert.equal(await page.run(`document.getElementById('source').value`), `o/r/a@${commit}`);
  clean(page);
});

test('a download for one skill says what it leaves out, and is never empty', { skip }, async t => {
  const { dir } = await repository(t, { 'skills/a/SKILL.md': skillText('Read [b](../b/SKILL.md) first. Use AskUserQuestion.', '', 'a'), 'skills/b/SKILL.md': skillText('x', '', 'b') }), page = await visit('o/r', fakeGitHub({ 'o/r': dir }));
  await page.run(`document.querySelector('[aria-label^="a for Codex"]').click()`);
  await page.until(`document.querySelector('#detail .needs')`);
  assert.match(await text(page, '#detail .needs'), /uses b\..*does not contain it/);
  const result = await page.run(`(async () => { const { Engine } = await import('./engine/client.js'), engine = new Engine(); await engine.run('open', { source: null, targets: ['codex'] }); try { await engine.run('zip', { targets: ['codex'], skill: 'nope', target: 'codex' }); return 'empty'; } catch (e) { return e.message; } finally { engine.stop(); } })()`);
  assert.match(result, /nothing to download/);
  clean(page);
});

test('a finding beyond the end of the comparison leads to GitHub', { skip }, async t => {
  const lines = Array.from({ length: 3200 }, (_, i) => i === 3150 ? 'Look into .cursor/rules.' : `Line ${i}`), { dir } = await repository(t, { 'a/SKILL.md': skillText(['Use AskUserQuestion.', ...lines].join('\n'), 'disable-model-invocation: true', 'a') }), page = await visit('o/r', fakeGitHub({ 'o/r': dir }));
  await page.until(`document.querySelector('#detail .attention button.link')`);
  await page.run(`document.querySelector('#detail .attention button.link').click()`);
  await page.until(`document.activeElement.href?.startsWith('https://github.com/o/r/blob/${git(dir, 'rev-parse', 'HEAD')}/a/SKILL.md?plain=1#L3')`);
  clean(page);
});

test('a link fills in the form and starts nothing', { skip }, async t => {
  await start();
  const { dir } = await repository(t, { 'a/SKILL.md': skillText('x', '', 'a') }), github = fakeGitHub({ 'o/r': dir }), page = await browser.page(site.url + '#source=o%2Fr&targets=pi,nonsense,__proto__', { github });
  await page.until(`document.querySelector('.message')`);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual([github.requests.length, await page.run(`document.getElementById('source').value`), await page.run(`[...document.querySelectorAll('input[name=target]:checked')].map(i => i.value).join()`)], [0, 'o/r', 'pi']);
  await press(page, 'Analyse & Convert');
  await page.until(`document.querySelector('#detail')`);
  clean(page);
});

test('it fits a phone, follows the system colours, and can be used without a mouse', { skip }, async () => {
  for (const [width, scheme] of [[360, 'dark'], [390, 'light'], [768, 'dark'], [1280, 'light']]) {
    const page = await visit(null, undefined, { width, height: 800, scheme });
    assert.ok(await page.run('document.documentElement.scrollWidth <= innerWidth'), `${width} is too narrow`);
    assert.equal(await page.run(`[...document.querySelectorAll('header button, header a, #form button, .actions button')].filter(b => b.offsetParent && (b.getBoundingClientRect().right > innerWidth + 1 || b.getBoundingClientRect().left < 0)).length`), 0, `something is cut off at ${width}`);
    assert.equal(await page.run('getComputedStyle(document.body).backgroundColor'), scheme === 'dark' ? 'rgb(10, 15, 20)' : 'rgb(246, 248, 250)');
    // Everything that can be used has a name, and is a real control.
    assert.equal(await page.run(`[...document.querySelectorAll('button, input, a')].filter(e => !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length)).length`), 0);
    if (width < 700) assert.deepEqual(await page.run(`[...document.querySelectorAll('button:not(.link), .chip')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.innerText)`), [], 'large enough for a finger');
    clean(page);
    await page.close();
  }
  // The names in the picture at the top are never cut in two, at any width.
  const sized = await visit(null), cut = [];
  const overlapping = `(() => { const boxes = [...document.querySelectorAll('#form button, #form .chip, #form legend, #source')].filter(e => e.offsetParent).map(e => [e.innerText || e.id, e.getBoundingClientRect()]), found = []; for (const [i, [a, p]] of boxes.entries()) for (const [b, q] of boxes.slice(i + 1)) if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) found.push(a + ' / ' + b); return found; })()`;
  for (let width = 330; width <= 1300; width += 30) {
    await sized.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
    if (!await sized.run(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.scene')].every(s => s.scrollWidth <= s.clientWidth && s.querySelector('code').scrollWidth <= s.querySelector('code').clientWidth)`)) cut.push(width);
    assert.deepEqual(await sized.run(overlapping), [], `controls lie on each other at ${width}`);
  }
  assert.deepEqual(cut, []);
  const page = await visit(null);
  // The choice of a wide window is not kept where there is no room for it.
  await press(page, 'Side by side');
  await page.until(`document.querySelector('.diff.split')`);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await page.until(`!document.querySelector('.diff.split') && document.querySelector('.diff')`);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.until(`document.querySelector('.diff.split')`);
  await page.run(`document.querySelector('#theme [aria-label=Dark]').click()`);
  assert.equal(await page.run('getComputedStyle(document.body).backgroundColor'), 'rgb(10, 15, 20)');
  assert.equal(await page.run(`document.querySelector('#theme [aria-label=Dark]').getAttribute('aria-pressed')`), 'true');
  assert.equal(await page.run(`localStorage.getItem('skillbridge-theme')`), 'dark');
  await page.run('localStorage.clear()');
});

test('text can be read in both schemes: the contrast is at least 4.5 to 1', { skip }, async () => {
  for (const scheme of ['light', 'dark']) {
    const page = await visit(null, undefined, { scheme }), low = await page.run(`(() => {
      document.getAnimations().forEach(a => a.finish());
      const parse = c => { const m = c.match(/[\\d.]+/g).map(Number); return m.length > 3 ? m : [...m, 1]; };
      const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])), light = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const background = e => { const layers = []; for (; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3]) layers.push(c); if (c[3] === 1) break; } return layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255]); };
      const found = new Set(), walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) { const e = walker.currentNode.parentElement; if (!walker.currentNode.data.trim() || !e.offsetParent || e.closest('.sr-only, .skip, noscript, script')) continue; const b = background(e), style = getComputedStyle(e); let c = parse(style.color); c[3] *= Number(style.opacity); const [x, y] = [light(over(c, b)), light(b)].sort((p, q) => q - p), ratio = (x + 0.05) / (y + 0.05); if (ratio < 4.5) found.add(e.tagName + '.' + e.className + ' ' + ratio.toFixed(2) + ' ' + walker.currentNode.data.trim().slice(0, 20)); }
      for (const e of document.querySelectorAll('#source, .chip span')) { const [x, y] = [light(parse(getComputedStyle(e).borderTopColor)), light(background(e.parentElement))].sort((p, q) => q - p), ratio = (x + 0.05) / (y + 0.05); if (ratio < 3) found.add('border of ' + (e.id || e.innerText) + ' ' + ratio.toFixed(2)); }
      return [...found];
    })()`);
    assert.deepEqual(low, [], scheme);
  }
});
