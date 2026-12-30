// The playground in Safari and Firefox. Runs only where it is asked for:
//
//   PLAYGROUND_DRIVERS=safari,firefox node --test test/playground-drivers.test.js
//
// Safari has to be allowed first: sudo safaridriver --enable. CI does that on
// its own computers, so nobody has to change theirs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { convert, TARGETS } from '../src/index.js';
import { build } from '../scripts/playground/build.js';
import { fakeGitHub } from '../scripts/playground/chrome.js';
import { serve } from '../scripts/playground/serve.js';
import { drive, serveGitHub } from '../scripts/playground/webdriver.js';
import { ROOT, sameAsCommandLine, skillText, unzip, workspace, write } from './helpers.js';

const names = (process.env.PLAYGROUND_DRIVERS ?? '').split(',').filter(Boolean), shots = process.env.PLAYGROUND_SCREENSHOTS;
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
const evil = '<img src=x onerror="document.title=\'hacked\'"><script>document.title="hacked"</script>';

/** Run the engine on some repositories, and write down what it made. */
const PROBE = `import { Engine } from './engine/client.js';
const { sources, targets } = JSON.parse(decodeURIComponent(location.hash.slice(1))), done = [];
for (const source of sources) {
  const engine = new Engine();
  try {
    const { report } = await engine.run('open', { source, targets }), bytes = new Uint8Array(await engine.run('zip', { targets }));
    let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    done.push({ report: JSON.stringify(report), archive: btoa(text) });
  } catch (error) { done.push({ error: String(error?.stack ?? error) }); }
  engine.stop();
}
document.getElementById('result').textContent = JSON.stringify(done);`;
/** What the rules of the page allow, on the page and in a worker that starts like ours. */
const RULES = `const [allowed, refused] = JSON.parse(decodeURIComponent(location.hash.slice(1)));
const attempt = where => fetch(where).then(() => 'sent', () => 'refused');
const url = URL.createObjectURL(new Blob(['onmessage = ({ data }) => Promise.all(data.map(where => fetch(where).then(() => "sent", () => "refused"))).then(postMessage)'], { type: 'text/javascript' }));
const policy = globalThis.trustedTypes?.createPolicy('skillbridge-worker', { createScriptURL: value => value });
const worker = new Worker(policy ? policy.createScriptURL(url) : url), inWorker = await new Promise((resolve, reject) => { worker.onmessage = e => resolve(e.data); worker.onerror = e => reject(new Error(e.message)); worker.postMessage([allowed + '?worker', refused + '?worker']); });
document.getElementById('result').textContent = JSON.stringify({ page: [await attempt(allowed + '?page'), await attempt(refused + '?page')], inWorker, inline: document.title });`;

for (const name of ['safari', 'firefox']) {
  test(`${name}: the same results as the command line, and a page that works`, { skip: !names.includes(name) && 'asked for with PLAYGROUND_DRIVERS' }, async t => {
    const difficult = await write(path.join(await workspace(t), 'repo'), {
      LICENSE: 'MIT', '.claude-plugin/plugin.json': '{"name":"kit"}',
      'skills/a/SKILL.md': skillText(`Use AskUserQuestion. Then run /b and !\`date\` with $ARGUMENTS.\r\n\ufeffünï 🚀 \u202e hidden ${evil}`, 'disable-model-invocation: true\nallowed-tools: Bash', 'a'), 'skills/a/run.sh': '#!/bin/sh\necho', 'skills/a/raw.bin': Buffer.from([0, 255, 10, 13, 0]), 'skills/a/ü b/#%20.md': 'odd',
      'skills/b/SKILL.md': skillText('fine', 'version: 1.0', 'b'), 'skills/broken/SKILL.md': evil
    }), kit = path.join(await workspace(t), 'kit');
    await fs.cp(path.join(ROOT, 'test/fixtures/flow-kit'), kit, { recursive: true });
    for (const dir of [difficult, kit]) { git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'one'); }
    const repositories = { 'o/difficult': difficult, 'o/kit': kit }, folder = await workspace(t), downloads = await workspace(t);

    const github = await serveGitHub(fakeGitHub(repositories));
    t.after(() => github.close());
    const elsewhere = await serveGitHub(fakeGitHub({}));
    t.after(() => elsewhere.close());
    const dist = path.join(folder, 'dist');
    await build(dist, github.url);
    const head = (await fs.readFile(path.join(dist, 'index.html'), 'utf8')).match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)[0];
    for (const [file, code] of [['probe', PROBE], ['rules', RULES]]) await write(dist, { [`${file}.js`]: code, [`${file}.html`]: `<!doctype html><meta charset="utf-8">${head}<title>fine</title><pre id="result"></pre><script>document.title = 'hacked'</script><script type="module" src="${file}.js"></script>` });
    const site = await serve(dist);
    t.after(() => site.close());
    const page = await drive(name, { downloads });
    t.after(() => page.close());
    t.diagnostic(page.version);
    const result = async () => JSON.parse(await page.until(`document.getElementById('result')?.textContent`, 60_000)), ask = (file, data) => page.go(`${site.url}${file}.html#${encodeURIComponent(JSON.stringify(data))}`);

    // For a person to look at. Not in Safari: on GitHub's computers its driver
    // returns an empty picture even of a page with nothing but a heading.
    const picture = async what => { if (shots && name !== 'safari') await page.screenshot(path.join(shots, `${name}-${what}.png`)); };

    await t.test('byte for byte', async t => {
      const sources = Object.keys(repositories), targets = [...TARGETS];
      await ask('probe', { sources, targets });
      for (const [i, web] of (await result()).entries()) {
        assert.equal(web.error, undefined, sources[i]);
        const cli = await convert(sources[i], { targets, git: { url: pathToFileURL(repositories[sources[i]]).href, protocol: 'file' } });
        assert.ok(await sameAsCommandLine(t, { report: web.report, files: unzip(Buffer.from(web.archive, 'base64')) }, cli) > 20);
      }
    });

    await t.test('the rules for the network and for scripts', async () => {
      await ask('rules', [`${github.url}/allowed`, `${elsewhere.url}/refused`]);
      assert.deepEqual(await result(), { page: ['sent', 'refused'], inWorker: ['sent', 'refused'], inline: 'fine' });
      assert.deepEqual([github.others.sort(), elsewhere.others], [['/allowed?page', '/allowed?worker'], []], 'and nothing arrived elsewhere');
    });

    const press = label => page.run(`const b = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === arguments[0]); if (!b) throw new Error('No button ' + arguments[0]); b.click();`, label);
    const text = selector => page.run(`return (document.querySelector(arguments[0])?.innerText ?? '').replace(/\\s+/g, ' ').trim()`, selector), ready = `document.querySelector('#detail .file') && !document.getElementById('results').inert`;
    await t.test('the page, from the first visit to a download', async () => {
      await page.size(1280, 950);
      await page.go(site.url);
      await page.until(ready);
      assert.equal(await text('.counts'), '2 skills × 3 platforms = 6 conversions 5 ready 1 to review');
      assert.match(await text('#detail .notes'), /Only when I ask" is kept/);
      assert.match(await text('#files'), /allow_implicit_invocation: false/);
      await picture('first');
      await page.run(`document.getElementById('source').value = 'o/difficult'; document.getElementById('form').requestSubmit();`);
      await page.until(`document.querySelector('#results h2')?.innerText === 'o/difficult' && ${ready}`);
      assert.match(await text('.counts'), /^2 skills × 3 platforms = 6 conversions .* 1 skill not converted$/);
      assert.equal(await page.run('return document.title'), 'SkillBridge Playground', 'nothing from the repository has run');
      assert.equal(await page.run(`return document.querySelectorAll('#results img, #results script').length`), 0);
      await press('Side by side');
      await page.until(`document.querySelector('.diff.split')`);
      await press('Whole file');
      await page.until(`document.querySelectorAll('.diff.split tr').length > 12`);
      await picture('repository');
      await press('Clear all');
      assert.deepEqual([await page.run(`return document.getElementById('results').inert`), await text('#targets-error')], [true, 'Choose at least one platform.']);
      await press('Select all');
      await page.until(`document.querySelectorAll('thead th').length === ${TARGETS.length + 1} && ${ready}`);
      await press('Download all (ZIP)');
      await page.until(`[...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Downloaded')`);
      if (name === 'firefox') {
        let file;
        for (let i = 0; i < 100 && !(file = (await fs.readdir(downloads)).find(f => f.endsWith('.zip'))); i++) await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(file, 'skillbridge-o-difficult.zip');
        assert.ok(unzip(await fs.readFile(path.join(downloads, file))).has('codex/a/agents/openai.yaml'));
      }
    });

    await t.test('light, dark, wide and narrow', async () => {
      for (const width of [1280, 820, 600]) {
        await page.size(width, 900);
        for (const [scheme, colour] of [['Dark', 'rgb(14, 14, 16)'], ['Light', 'rgb(246, 246, 247)']]) {
          await page.run(`document.querySelector('#theme [aria-label=' + arguments[0] + ']').click()`, scheme);
          assert.equal(await page.run('return getComputedStyle(document.body).backgroundColor'), colour);
          // Buttons and ticks change slowly, so they are given a moment to arrive.
          await page.until(`getComputedStyle(document.querySelector('#theme [aria-pressed=true]')).backgroundColor === getComputedStyle(document.querySelector('#form')).backgroundColor && [...document.querySelectorAll('.chip input:checked + span svg')].every(e => getComputedStyle(e).opacity === '1') && document.getAnimations().length === 0`, 5000);
        }
        assert.deepEqual(await page.run(`const boxes = [...document.querySelectorAll('#form button, #form .chip, #form legend, #source')].map(e => [e.innerText || e.id, e.getBoundingClientRect()]), found = document.documentElement.scrollWidth > innerWidth ? ['the page is too wide'] : []; for (const [i, [a, p]] of boxes.entries()) for (const [b, q] of boxes.slice(i + 1)) if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) found.push(a + ' / ' + b); return found;`), [], String(width));
        await picture(width);
      }
    });

    await t.test('a problem, and Stop', async () => {
      await page.run(`document.getElementById('source').value = 'o/nothing'; document.getElementById('form').requestSubmit();`);
      await page.until(`document.querySelector('.message h2')?.innerText === 'Repository not found'`);
      await page.run(`document.getElementById('source').value = 'o/kit'; document.getElementById('form').requestSubmit(); document.getElementById('go').click();`);
      await page.until(`document.querySelector('.message h2')?.innerText === 'Check stopped'`);
    });
  });
}
