// The playground without a browser: that it uses the compiler as it is, that the
// browser versions of Node.js modules are right, and that the limits hold.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { before, after } from 'node:test';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { convert, TARGETS, writeExport } from '../src/index.js';
import { parseGitHubSource } from '../src/sources/github.js';
import { assertSameCode, build, redirect } from '../scripts/playground/build.js';
import { serve } from '../scripts/playground/serve.js';
import { example, ROOT, skillText, unzip, workspace, write } from './helpers.js';

let dist, page;
before(async () => {
  dist = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-playground-')), 'dist');
  await build(dist);
  page = name => import(pathToFileURL(path.join(dist, name)).href);
});
after(() => fs.rm(path.dirname(dist), { recursive: true, force: true }));

const sha = data => createHash('sha256').update(data).digest('hex');
const files = async dir => (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/')).sort();

test('the compiler in the page differs from src/ in the places of imports only', async () => {
  const replaced = ['sources/index.js'], unused = ['cli.js'], own = /^(?:browser|yaml)\//;
  const built = (await files(path.join(dist, 'compiler'))).filter(f => !own.test(f)), source = (await files(path.join(ROOT, 'src'))).filter(f => !unused.includes(f));
  assert.deepEqual(built, source);
  let imports = 0;
  for (const file of source.filter(f => !replaced.includes(f))) {
    const [a, b] = (await Promise.all([path.join(ROOT, 'src', file), path.join(dist, 'compiler', file)].map(f => fs.readFile(f, 'utf8')))).map(t => t.replaceAll('\r\n', '\n').split('\n'));
    assert.equal(a.length, b.length, file);
    a.forEach((line, i) => { if (line !== b[i]) { imports++; assert.match(line, /^import .* from '(?:node:[a-z_/]+|yaml)';$/, `${file}:${i + 1}`); assert.equal(line.split(" from '")[0], b[i].split(" from '")[0]); } });
  }
  assert.ok(imports > 5);
});

test('the build stops at anything that would make it another compiler', () => {
  assert.throws(() => redirect("import net from 'node:net';", 'x.js'), /no browser version/);
  assert.equal(redirect("import path from 'node:path';\nconst a = 'node:path';", 'a/b.js'), "import path from '../browser/path.js';\nconst a = 'node:path';");
  // A text that only looks like an import stays as it is.
  const text = "import p from 'yaml';\nconst example = `\nimport path from 'node:path';\n`;";
  assert.equal(redirect(text, 'x.js'), "import p from './yaml/index.js';\nconst example = `\nimport path from 'node:path';\n`;");
  assert.throws(() => assertSameCode('// x\rimport `', '// x\rimport `', 'x.js'), /line endings/);
  const right = "import p from './yaml/index.js';\nx;";
  assert.doesNotThrow(() => assertSameCode("import p from 'yaml';\nx;", right, 'x.js'));
  for (const [a, b] of [['x;', 'y;'], ['x;', 'x;\ny;'], ["import p from 'yaml';\nx;", right.replace('p', 'q')], ["import p from 'yaml';\nx;", right.replace('yaml/index', 'browser/buffer')], ["import p from 'yaml';\nx;", "import p from 'yaml';\nx;"], [text, redirect(text, 'x.js').replace('node:path', './p.js')], ["x;\nimport p from 'yaml';", "x;\nimport p from 'yaml';"], ["import('fs');", "import('fs');"], ["import (` from './x.js';\nimport path from 'node:path';\n`);", "import (` from './x.js';\nimport path from './browser/path.js';\n`);"]]) assert.throws(() => assertSameCode(a, b, 'x.js'), Error, b);
});

test('the browser versions of Node.js modules give the same results', async () => {
  const { sha256 } = await page('compiler/browser/crypto.js'), { default: posix } = await page('compiler/browser/path.js'), { Buffer: Bytes } = await page('compiler/browser/buffer.js');
  for (const length of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 70_001]) { const data = randomBytes(length); assert.equal(sha256(data), sha(data), String(length)); }

  const parts = ['', '.', '..', '/', 'a', 'b.md', '.hidden', 'c.', 'x y', 'ü', 'd.tar.gz'];
  let seed = 7;
  const pick = () => parts[(seed = seed * 48271 % 2147483647) % parts.length], some = () => Array.from({ length: 1 + pick().length % 4 }, pick).join(pick() === 'a' ? '//' : '/');
  for (let i = 0; i < 4000; i++) {
    const [a, b] = [some(), some()];
    for (const name of ['normalize', 'basename', 'dirname', 'extname']) assert.equal(posix[name](a), path.posix[name](a), `${name}(${JSON.stringify(a)})`);
    assert.equal(posix.join(a, b), path.posix.join(a, b), `join(${JSON.stringify([a, b])})`);
    assert.equal(posix.resolve('/r', a, b), path.posix.resolve('/r', a, b), `resolve(${JSON.stringify([a, b])})`);
    if (/[^/]/.test(a)) assert.equal(posix.basename(a, '.md'), path.posix.basename(a, '.md'), a);
  }

  for (const data of ['', 'plain', '\ufeffwith a mark', 'ünï 🚀', randomBytes(300)]) {
    assert.deepEqual([...Bytes.from(data)], [...Buffer.from(data)]);
    assert.equal(Bytes.from(data).toString('utf8'), Buffer.from(data).toString('utf8'));
    assert.equal(Bytes.from(data).toString('utf8', 0, 7), Buffer.from(data).toString('utf8', 0, 7));
  }
  assert.deepEqual([...Bytes.concat([Bytes.from('a'), Bytes.from('bc')])], [97, 98, 99]);
  assert.ok(Bytes.from('abc').subarray(1).equals(Bytes.from('bc')));
  assert.equal(Bytes.byteLength('ü'), 2);
  assert.throws(() => Bytes.from('00', 'hex'), /UTF-8/);
});

// ---- Reading from GitHub, with answers made here

const hash = text => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex'), COMMIT = 'c'.repeat(40);
/** A GitHub that has these files. `change` can replace any answer. */
function github(content, change = () => null) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push(url);
    const { hostname, pathname } = new URL(url), other = await change({ url, api: hostname === 'api.github.com', calls, options });
    if (other instanceof Response) return other;
    if (pathname.includes('/commits/')) return new Response(COMMIT);
    if (pathname.includes('/git/trees/')) return Response.json({ truncated: false, tree: Object.entries(content).map(([file, text]) => ({ path: file, mode: '100644', type: 'blob', sha: hash(text), size: Buffer.byteLength(text) })), ...other });
    return new Response(content[decodeURIComponent(pathname).split('/').slice(4).join('/')] ?? null, {});
  };
  return { fetch, calls };
}
const REPO = { LICENSE: 'MIT', 'skills/a/SKILL.md': skillText('x', '', 'a'), 'skills/a/notes.md': 'n', 'skills/b/SKILL.md': skillText('y', '', 'b'), 'big/data.bin': 'z'.repeat(5000) };
async function opened(content, { change, limits, source = 'o/r', onProgress } = {}) {
  const { openRepository } = await page('engine/github.js'), { LIMITS } = await page('engine/limits.js'), server = github(content, change);
  return { calls: server.calls, tree: await openRepository(parseGitHubSource(source), { fetch: server.fetch, limits: { ...LIMITS, ...limits }, onProgress }) };
}
const problem = (code, pattern = /./) => error => { assert.equal(error.code, code, error.stack); assert.match(error.message, pattern); return true; };

test('a repository is read in two API requests, and only the skills are downloaded', async () => {
  const seen = [], { tree, calls } = await opened(REPO, { onProgress: p => seen.push(p) });
  assert.equal(calls.filter(u => u.startsWith('https://api.github.com/')).length, 2);
  assert.deepEqual(calls.filter(u => u.startsWith('https://raw.githubusercontent.com/')).map(u => u.split(COMMIT + '/')[1]).sort(), ['skills/a/SKILL.md', 'skills/a/notes.md', 'skills/b/SKILL.md']);
  assert.ok(calls.every(u => u.startsWith('https://api.github.com/repos/o/r/') || u.startsWith(`https://raw.githubusercontent.com/o/r/${COMMIT}/`)));
  assert.deepEqual(tree.provenance, { type: 'github', repository: 'o/r', commit: COMMIT, path: '.', requestedRef: null, pinned: false });
  assert.deepEqual([...new Set(seen.map(p => p.stage))], ['commit', 'listing', 'files']);
  assert.deepEqual(seen.at(-1), { stage: 'files', done: 3, total: 3, bytes: seen.at(-1).totalBytes, totalBytes: seen.at(-1).totalBytes });
  await tree.read('LICENSE');
  await tree.read('LICENSE');
  assert.equal(calls.filter(u => u.endsWith('/LICENSE')).length, 1, 'nothing is downloaded twice');
});

test('after one failure, nothing more is downloaded', async () => {
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`s/n${String(i).padStart(2, '0')}/SKILL.md`, skillText('x', '', `n${i}`)]));
  let calls;
  await assert.rejects(opened(many, { limits: { parallel: 2 }, change: async request => { ({ calls } = request); if (request.url.includes('/n00/')) return new Response('', { status: 404 }); if (!request.api) await new Promise(resolve => setTimeout(resolve, 5)); } }), problem('network', /404/));
  const asked = calls.length;
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual([calls.length, asked <= 4], [asked, true]);
});

test('names of files cannot change where a request goes', async () => {
  const odd = { 'a/SKILL.md': skillText('x', '', 'a'), 'a/q?x=1#y': '1', 'a/%2e%2e%2f': '2', 'a/ü b': '3', 'a/\\evil': '4' }, { calls } = await opened(odd);
  for (const url of calls.slice(2)) { const { host, pathname, search, hash: fragment } = new URL(url); assert.deepEqual([host, search, fragment], ['raw.githubusercontent.com', '', '']); assert.ok(Object.hasOwn(odd, decodeURIComponent(pathname).split('/').slice(4).join('/')), url); }
});

test('files that usually hold credentials are not even downloaded', async () => {
  const { calls } = await opened({ ...REPO, 'skills/a/.env': 'SECRET=1', 'skills/a/id_rsa': 'x' });
  assert.ok(!calls.some(u => /\.env|id_rsa/.test(u)));
});

test('every kind of refusal is named', async () => {
  const status = (code, headers) => ({ api }) => api && new Response('{}', { status: code, headers }), reset = Math.floor(Date.now() / 1000) + 600;
  await assert.rejects(opened(REPO, { change: status(404) }), problem('not-found'));
  await assert.rejects(opened(REPO, { change: status(422), source: 'o/r@nope' }), problem('no-ref', /nope/));
  await assert.rejects(opened(REPO, { change: status(409) }), problem('no-skills', /empty/));
  await assert.rejects(opened(REPO, { change: status(500) }), problem('network', /500/));
  await assert.rejects(opened(REPO, { change: status(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }) }), error => problem('rate-limit')(error) && error.data.resetAt === reset * 1000);
  await assert.rejects(opened(REPO, { change: status(429, { 'retry-after': '60' }) }), error => problem('rate-limit')(error) && error.data.resetAt > Date.now());
  await assert.rejects(opened(REPO, { change: ({ api }) => !api && new Response('', { status: 429 }) }), problem('rate-limit'));
  await assert.rejects(opened(REPO, { change: status(403) }), problem('network', /403/));
  await assert.rejects(opened(REPO, { source: 'o/r/nothing' }), problem('no-folder', /nothing/));
  await assert.rejects(opened({ 'README.md': 'x' }), problem('no-skills', /SKILL\.md/));
  await assert.rejects(opened(REPO, { change: () => { throw new TypeError('offline'); } }), problem('network'));
});

test('a request that fails once is tried again, and a refusal is not', async () => {
  let failures = 0;
  await opened(REPO, { change: () => { if (failures++ === 0) throw new TypeError('offline'); } });
  const { openRepository } = await page('engine/github.js'), server = github(REPO, () => new Response('', { status: 429 }));
  await assert.rejects(openRepository(parseGitHubSource('o/r'), { fetch: server.fetch }));
  assert.equal(server.calls.length, 1);
});

test('an incomplete or senseless listing gives no result', async () => {
  const listing = body => ({ url }) => url.includes('/trees/') ? body instanceof Response ? body : Response.json(body) : null, entry = { path: 'a/SKILL.md', mode: '100644', type: 'blob', sha: hash('x'), size: 1 };
  await assert.rejects(opened(REPO, { change: listing({ truncated: true, tree: [entry] }) }), problem('incomplete'));
  await assert.rejects(opened(REPO, { change: listing({ tree: [entry] }) }), problem('incomplete'));
  await assert.rejects(opened(REPO, { limits: { listed: 2 } }), problem('incomplete'));
  await assert.rejects(opened(REPO, { limits: { listingBytes: 100 } }), problem('incomplete'));
  await assert.rejects(opened(REPO, { change: listing(new Response('<html>')) }), problem('network'));
  await assert.rejects(opened(REPO, { change: listing({ truncated: false, tree: [{ ...entry, sha: '../x' }] }) }), problem('network'));
  await assert.rejects(opened(REPO, { change: ({ url }) => url.includes('/commits/') && new Response('main') }), problem('network'));
});

test('content that is not what the commit lists is noticed', async () => {
  const instead = text => ({ url }) => url.endsWith('notes.md') && new Response(text);
  for (const text of ['m', '', 'nn', 'n'.repeat(1_000_000)]) await assert.rejects(opened(REPO, { change: instead(text) }), problem('changed', /notes\.md/), JSON.stringify(text.slice(0, 5)));
});

test('a download ends when it is larger than announced, whatever its header says', async () => {
  let sent = 0;
  const endless = () => new Response(new ReadableStream({ pull(controller) { sent++; controller.enqueue(new Uint8Array(65_536)); } }), { headers: { 'content-length': '1' } });
  await assert.rejects(opened(REPO, { change: ({ url }) => url.endsWith('notes.md') && endless() }), problem('changed'));
  assert.ok(sent < 10, String(sent));
});

test('too many or too large files stop before the download, and smaller folders are offered', async () => {
  const many = Object.fromEntries(['x', 'y'].flatMap(group => ['1', '2'].flatMap(n => [[`${group}/s${n}/SKILL.md`, skillText('x', '', `${group}${n}`)], [`${group}/s${n}/more.md`, 'm']])));
  for (const limits of [{ files: 5 }, { bytes: 150 }]) {
    let server;
    await assert.rejects(opened(many, { limits, change: ({ calls }) => { server = calls; } }), error => { problem('too-large', /limit in the browser/)(error); assert.deepEqual(error.data.folders.slice(0, 2), [{ folder: 'x', skills: 2 }, { folder: 'y', skills: 2 }]); assert.equal(error.data.total, 6); return true; });
    assert.equal(server.length, 2, 'no file was downloaded');
  }
  // A file that is read later counts as well.
  const { tree } = await opened(REPO, { limits: { files: 3 } });
  await assert.rejects(tree.read('LICENSE'), problem('too-large'));
  assert.equal(tree.failure.code, 'too-large', 'the page has to know, even if the compiler can do without the file');
});

test('a server that does not answer is given up', async () => {
  const silent = ({ options }) => new Promise((_, reject) => { options.signal.addEventListener('abort', () => reject(options.signal.reason)); });
  // Older versions of Node.js end while they wait for such a time limit, if nothing else is left to do.
  const awake = setInterval(() => {}, 1_000);
  try { await assert.rejects(opened(REPO, { change: silent, limits: { requestMs: 30 } }), problem('slow')); } finally { clearInterval(awake); }
});

// ---- ZIP

test('the ZIP has the same files as the command line writes', async t => {
  const { exportFiles, zip } = await page('engine/zip.js');
  for (const name of ['claude-code/release-kit', 'claude-code/review-gate', 'cursor/review-loop']) {
    const result = await convert(example(name), { targets: TARGETS }), dir = await writeExport(result, path.join(await workspace(t), 'out')), found = unzip(await zip(exportFiles(result.outputs, result.report)));
    assert.deepEqual([...found.keys()].sort(), await files(dir));
    for (const [file, { content, mode }] of found) {
      assert.ok(content.equals(await fs.readFile(path.join(dir, file))), file);
      if (process.platform !== 'win32') assert.equal(mode & 0o777, (await fs.stat(path.join(dir, file))).mode & 0o777, file);
    }
  }
});

test('the ZIP keeps names, permissions and any content, and has the checksums that others expect', async () => {
  const { crc32, zip } = await page('engine/zip.js'), content = { 'ü/🚀.md': 'text', empty: '', random: randomBytes(5000), 'run.sh': 'echo' };
  const found = unzip(await zip(Object.entries(content).map(([name, data]) => ({ path: name, data: Buffer.from(data), executable: name.endsWith('.sh') }))));
  assert.deepEqual([...found.keys()], Object.keys(content));
  for (const [name, data] of Object.entries(content)) assert.ok(found.get(name).content.equals(Buffer.from(data)), name);
  assert.deepEqual([found.get('run.sh').mode, found.get('empty').mode], [0o100755, 0o100644]);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('no name from a repository can leave the folder of the ZIP', async () => {
  const { exportFiles } = await page('engine/zip.js'), one = (change = {}, file = {}) => [{ target: 'codex', name: 'a', files: [{ path: 'SKILL.md', data: Buffer.from('x'), executable: false, ...file }], ...change }];
  assert.deepEqual(exportFiles(one()).map(f => f.path), ['codex/a/SKILL.md']);
  for (const bad of ['../x', 'a/../../x', '/etc/x', 'C:\\x', 'a\\..\\x', '..', '', 'a//b', './a', 'nul', 'a/con.txt', 'x\0y', 'x\n', null, 5, 'a:b']) assert.throws(() => exportFiles(one({}, { path: bad })), problem('unsafe'), JSON.stringify(bad));
  for (const name of ['../x', 'A', '', 'con', 'a/b', null]) assert.throws(() => exportFiles(one({ name })), problem('unsafe'), JSON.stringify(name));
  for (const target of ['..', 'nope', undefined, '__proto__']) assert.throws(() => exportFiles(one({ target })), problem('unsafe'), String(target));
  assert.throws(() => exportFiles([...one(), ...one({}, { path: 'skill.MD' })]), problem('unsafe', /twice/));
  for (const sign of ['\u202e', '\u200b', '\ufeff', '\u2066', '\u200c', '\u200d']) assert.throws(() => exportFiles(one({}, { path: `note${sign}abc.txt` })), problem('unsafe', /cannot be seen/));
  assert.equal(exportFiles(one({}, { path: '👩\u200d💻.md' })).length, 1, 'joined signs are ordinary text');
  assert.throws(() => exportFiles([]), problem('output', /nothing/), 'an empty file is no download');
  const { LIMITS } = await page('engine/limits.js');
  for (const limits of [{ outputFiles: 0 }, { outputBytes: 0 }]) assert.throws(() => exportFiles(one(), null, { ...LIMITS, ...limits }), problem('output'));
});

// ---- The page itself

test('the page cannot turn text into code, and talks to GitHub only', async () => {
  const own = [...(await files(path.join(ROOT, 'playground'))).filter(f => !f.startsWith('dist/') && f.endsWith('.js'))];
  assert.ok(own.length > 8);
  for (const file of own) {
    const text = await fs.readFile(path.join(ROOT, 'playground', file), 'utf8');
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|srcdoc|createContextualFragment|DOMParser|javascript:|sendBeacon|XMLHttpRequest|WebSocket|EventSource|document\.cookie/, file);
    for (const [address] of text.matchAll(/https?:\/\/[\w.-]+/g)) assert.ok(['https://github.com', 'https://api.github.com', 'https://raw.githubusercontent.com', 'http://www.w3.org'].includes(address), `${file}: ${address}`);
  }
  const html = await fs.readFile(path.join(dist, 'index.html'), 'utf8'), policy = Object.fromEntries(html.match(/Content-Security-Policy" content="([^"]+)"/)[1].split('; ').map(p => [p.split(' ')[0], p.split(' ').slice(1).join(' ')]));
  assert.deepEqual(policy, { 'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'img-src': 'data:', 'connect-src': 'https://api.github.com https://raw.githubusercontent.com', 'worker-src': "'self' blob:", 'base-uri': "'none'", 'form-action': "'none'", 'require-trusted-types-for': "'script'", 'trusted-types': 'skillbridge-worker' });
  assert.doesNotMatch(html, /<script(?![^>]* src=)|<[^>]+ on\w+=|<[^>]+ style=/i);
  assert.ok([...html.matchAll(/(?:src|href)="([^"]+)"/g)].every(([, to]) => /^(?:#|data:|https:\/\/github\.com\/|\.\/$|[\w.]+$)/.test(to)));
});

test('the local preview shows its own folder, to this computer only', async t => {
  const dir = await write(path.join(await workspace(t), 'site'), { 'index.html': 'hello', '../secret.js': 'secret', 'note.txt': 'x' }), server = await serve(dir);
  t.after(() => server.close());
  const get = (name, options) => fetch(server.url + name, options);
  assert.equal(await (await get('')).text(), 'hello');
  for (const name of ['%2e%2e/secret.js', '..%2fsecret.js', '%2e%2e%2fsecret.js', 'note.txt', 'missing.js', '%00']) assert.equal((await get(name)).status, 404, name);
  assert.equal((await get('', { method: 'POST' })).status, 405);
  const http = await import('node:http'), { port } = new URL(server.url);
  const status = await new Promise(resolve => http.get({ host: '127.0.0.1', port, headers: { host: 'evil.example' } }, r => { r.resume(); resolve(r.statusCode); }));
  assert.equal(status, 403, 'another website cannot use its own name for it');
});

// ---- The tests in a browser, without a browser

test('a browser that does not start fails the tests at once, and leaves nothing behind', { skip: typeof WebSocket === 'undefined' && 'needs Node.js 22' }, async t => {
  // One that ends at once, on every system, and one that is not there.
  for (const browser of [process.execPath, path.join(ROOT, 'no-such-browser')]) {
    const temporary = await workspace(t), { NODE_TEST_CONTEXT, ...env } = process.env, started = Date.now();
    const child = spawn(process.execPath, ['--test', '--test-name-pattern=first visit|a link fills in', 'test/playground-browser.test.js'], { cwd: ROOT, env: { ...env, CHROME_PATH: browser, TMPDIR: temporary, TEMP: temporary, TMP: temporary } });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 40_000), [code, signal] = await once(child, 'close');
    clearTimeout(timer);
    assert.deepEqual([code, signal], [1, null], `it did not end by itself after ${Date.now() - started} ms\n${output}`);
    assert.match(output, /The browser (?:ended with|could not be started)/, 'and it says why');
    assert.deepEqual((await fs.readdir(temporary)).filter(name => name.startsWith('skillbridge-')), []);
  }
});
