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
import test, { after, before } from 'node:test';
import { pathToFileURL } from 'node:url';
import { convert, TARGETS, writeExport } from '../src/index.js';
import { build } from '../scripts/playground/build.js';
import { fakeGitHub, findBrowser, openBrowser } from '../scripts/playground/chrome.js';
import { serve } from '../scripts/playground/serve.js';
import { ROOT, skillText, unzip, workspace, write } from './helpers.js';

const skip = !findBrowser() ? 'needs Chrome, Chromium or Edge' : typeof WebSocket === 'undefined' ? 'needs Node.js 22' : false;
let browser, site, folder;
before(async () => {
  if (skip) return;
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-site-'));
  await build(path.join(folder, 'dist'));
  [site, browser] = await Promise.all([serve(path.join(folder, 'dist')), openBrowser()]);
});
after(async () => { await browser?.close(); await site?.close(); if (folder) await fs.rm(folder, { recursive: true, force: true }); });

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
async function assertSame(t, page, source, options, targets) {
  const [web, cli] = await Promise.all([inBrowser(page, source, targets), convert(source, { ...options, targets })]);
  assert.equal(web.report, JSON.stringify(cli.report), 'the report');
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
    'skills/a/SKILL.md': skillText('Use AskUserQuestion. Then run /b and !`date` with $ARGUMENTS.\r\n\ufeffünï 🚀 \u202e hidden', 'disable-model-invocation: true\nallowed-tools: Bash', 'a'), 'skills/a/run.sh': '#!/bin/sh\necho', 'skills/a/raw.bin': Buffer.from([0, 255, 10, 13, 0]), 'skills/a/ü b/#?%20.md': 'odd', 'skills/a/.env': 'TOKEN=x',
    'skills/b/SKILL.md': skillText('fine', 'version: 1.0', 'b'), 'skills/broken/SKILL.md': 'no frontmatter', 'skills/linked/SKILL.md': skillText('x', '', 'linked'), 'skills/yaml/SKILL.md': '---\nname: [\n---\n', 'other/SKILL.md': skillText('x', '', 'other')
  }, async dir => { if (process.platform !== 'win32') await fs.symlink('../../LICENSE', path.join(dir, 'skills/linked/link')); });
  git(dir, 'tag', 'v1.2');
  git(dir, 'branch', 'feature/x');
  git(dir, 'config', 'uploadpack.allowReachableSHA1InWant', 'true');
  const page = await visit(null, fakeGitHub({ 'o/r': dir })), commit = git(dir, 'rev-parse', 'HEAD');
  for (const source of ['o/r', 'o/r/skills', 'o/r/skills/a@v1.2', 'o/r@feature/x', `o/r/skills@${commit}`, 'https://github.com/o/r/tree/main/skills']) await assertSame(t, page, source, options, ['codex', 'cursor', 'opencode', 'universal']);
  clean(page);
});

// ---- The page

test('the first visit shows an example without any network, and tells the main story', { skip }, async () => {
  const github = fakeGitHub({}), page = await visit(null, github);
  assert.match(await text(page, '#results h2'), /example/i);
  assert.match(await text(page, '#detail .notes'), /Only when I ask" is kept.*agents\/openai\.yaml/);
  assert.match(await text(page, '#detail'), /allow_implicit_invocation: false/);
  assert.deepEqual(github.requests, []);
  assert.equal(await page.run('location.hash'), '');
  clean(page);
});

test('checking a repository: overview, details, other agents, both layouts, and the command', { skip }, async t => {
  const { dir } = await repository(t, Object.fromEntries(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'].map((name, i) => [`skills/${name}/SKILL.md`, skillText(i ? 'Use AskUserQuestion.' : 'Look into .cursor/rules.', i ? '' : 'disable-model-invocation: true', name)])));
  const page = await visit('o/r/skills@main', fakeGitHub({ 'o/r': dir })), rows = () => page.run(`document.querySelectorAll('tbody th[scope=row]').length`);
  assert.equal(await text(page, '#results h2'), 'o/r/skills');
  assert.equal(await rows(), 7);
  assert.equal(await page.run(`document.querySelector('#results a').getAttribute('href')`), `https://github.com/o/r/tree/${git(dir, 'rev-parse', 'HEAD')}`);
  assert.equal(await page.run(`document.querySelectorAll('thead th').length`), 4);

  await page.run(`const s = document.querySelector('input[type=search]'); s.value = 'eta'; s.dispatchEvent(new Event('input'))`);
  assert.equal(await rows(), 3, 'beta, zeta and eta');
  await page.run(`const f = document.querySelector('input[type=search]'); f.value = ''; f.dispatchEvent(new Event('input')); document.querySelector('.tools input[type=checkbox]').click()`);
  assert.equal(await rows(), 1, 'only what needs a review');

  // Another choice of agents needs no new download.
  const before = await page.run(`performance.getEntriesByType('resource').length`);
  await page.run(`document.querySelector('input[value=pi]').click()`);
  await page.until(`document.querySelectorAll('thead th').length === 5`);
  assert.equal(await page.run(`performance.getEntriesByType('resource').length`), before);
  assert.match(await page.run('location.hash'), /^#source=o%2Fr%2Fskills%40main&targets=.*pi/);

  await press(page, 'Side by side');
  await page.until(`document.querySelector('.diff.split')`);
  await press(page, 'Whole file');
  await page.until(`[...document.querySelectorAll('.segmented button')].find(b => b.innerText === 'Whole file').getAttribute('aria-pressed') === 'true' && document.querySelector('.diff.split')`);
  await page.run(`navigator.clipboard.writeText = async text => { window.copied = text; }`);
  await press(page, 'Copy command');
  assert.equal(await page.until('window.copied'), `npx github:m-ved/skillbridge convert o/r/skills@${git(dir, 'rev-parse', 'HEAD')} --targets cursor,codex,opencode,pi`);
  clean(page);
});

test('nothing from a hostile repository becomes part of the page', { skip }, async t => {
  const evil = `<img src=x onerror="window.hacked=1"><script>window.hacked=1</script><svg onload="window.hacked=1">`;
  const { dir } = await repository(t, {
    'skills/a/SKILL.md': `---\nname: a\ndescription: ${JSON.stringify(evil)}\nlicense: ${JSON.stringify(evil)}\nmodel: ${JSON.stringify(evil)}\n---\n${evil}\n[x](javascript:window.hacked=1) \u202eesrever\u202c \u200bhidden \x1b[31m\nUse AskUserQuestion. See ../../${'secret'}.md\n`,
    'skills/unsafe/SKILL.md': skillText('x', '', 'unsafe'), 'skills/unsafe/<img src=x onerror=window.hacked=1>.sh': 'x', 'skills/<svg onload=window.hacked=1>/SKILL.md': 'broken', "skills/$(touch hacked)';x/SKILL.md": skillText('x', '', 'quoted')
  });
  if (process.platform === 'win32') return t.skip('these names do not exist on Windows');
  const page = await visit('o/r', fakeGitHub({ 'o/r': dir }));
  await page.until(`document.querySelector('#detail .file')`);
  assert.equal(await page.run('window.hacked'), undefined);
  assert.equal(await page.run(`document.querySelectorAll('#results img, #results script, #results svg:not(.i), #results a:not([href^="https://github.com/"])').length`), 0);
  const shown = await text(page, '#results');
  assert.match(shown, /<img src=x onerror=/, 'it is shown as text');
  assert.doesNotMatch(await page.run(`document.getElementById('results').textContent`), /[\u202a-\u202e\u200b\x1b]/, 'and signs that hide something are visible');
  assert.match(await page.run(`document.getElementById('results').textContent`), /\\u\{202e\}/);

  // A folder can be named like a command. The page quotes it for a shell.
  await enter(page, "o/r/skills/$(touch hacked)';x");
  await page.run(`navigator.clipboard.writeText = async text => { window.copied = text; }`);
  await press(page, 'Copy command');
  const line = (await page.until('window.copied')).replace(/^npx \S+ convert /, 'printf %s ').replace(/ --targets.*$/, '');
  assert.equal(execFileSync('/bin/sh', ['-c', line], { cwd: dir, encoding: 'utf8' }), `o/r/skills/$(touch hacked)';x@${git(dir, 'rev-parse', 'HEAD')}`);
  await assert.rejects(fs.access(path.join(dir, 'hacked')));
  clean(page);
});

test('the rules for the network hold in the page and in the worker', { skip }, async () => {
  const page = await visit(null), attempt = `fetch('https://example.com/x').then(() => 'sent', () => 'refused')`;
  assert.equal(await page.run(attempt), 'refused');
  const inWorker = await page.run(`new Promise(resolve => { const url = URL.createObjectURL(new Blob(['fetch("https://example.com/x").then(() => postMessage("sent"), () => postMessage("refused"))'])); const w = new Worker(trustedTypes.defaultPolicy ?? url); w.onmessage = e => resolve(e.data); }).catch(e => String(e))`);
  assert.match(inWorker, /TrustedScriptURL|refused/);
  // The same way in which the page starts its own worker.
  const code = await fs.readFile(path.join(ROOT, 'playground/engine/client.js'), 'utf8');
  assert.match(code, /new Blob\(\[code\]/);
  assert.equal(page.outside.length, 0, 'the browser refused before anything was sent');
  assert.match(await page.run(`(() => { try { document.body.innerHTML = '<b>x</b>'; return 'allowed'; } catch (e) { return e.message; } })()`), /TrustedHTML/);
});

test('progress is shown, and Stop ends the work at once', { skip }, async t => {
  const { dir } = await repository(t, Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`s${i}/SKILL.md`, skillText('x', '', `s${i}`)])));
  const github = fakeGitHub({ 'o/r': dir }, ({ kind }) => kind === 'file' ? { wait: 250 } : null), page = await visit(null, github);
  await enter(page, 'o/r', `document.querySelector('.working p')?.innerText.includes(' of 40 files')`);
  assert.match(await text(page, '.working [aria-current]'), /Get the skills/);
  assert.equal(await text(page, '#go'), 'Stop');
  await press(page, 'Stop');
  await page.until(`document.querySelector('.message.calm h2')?.innerText === 'Stopped'`);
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
  assert.ok(await page.run(`Math.max(...[...document.querySelectorAll('.notes p')].map(p => p.innerText.length)) < 2000`));
  clean(page);
});

test('a link fills in the form and starts nothing', { skip }, async t => {
  const { dir } = await repository(t, { 'a/SKILL.md': skillText('x', '', 'a') }), github = fakeGitHub({ 'o/r': dir }), page = await browser.page(site.url + '#source=o%2Fr&targets=pi,nonsense,__proto__', { github });
  await page.until(`document.querySelector('.message')`);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual([github.requests.length, await page.run(`document.getElementById('source').value`), await page.run(`[...document.querySelectorAll('input[name=target]:checked')].map(i => i.value).join()`)], [0, 'o/r', 'pi']);
  await press(page, 'Check it');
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
    assert.equal(await page.run(`[...document.querySelectorAll('button, input, a')].filter(e => !(e.getAttribute('aria-label') || e.innerText?.trim() || e.labels?.length)).length`), 0);
    clean(page);
    await page.close();
  }
  const page = await visit(null);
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
      return [...found];
    })()`);
    assert.deepEqual(low, [], scheme);
  }
});
