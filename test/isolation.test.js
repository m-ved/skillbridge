import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { startFakeModel } from '../scripts/compat/fake-model.js';
import { CLAIMS, createIsolation, isolatedEnv, judgeCanary, protectedPaths, sandboxProfile } from '../scripts/compat/isolation.js';
import { workspace, write } from './helpers.js';

test('environment isolation: no variable of the user reaches an agent', () => {
  const secrets = { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', GEMINI_API_KEY: 'c', GITHUB_TOKEN: 'd', AWS_SECRET_ACCESS_KEY: 'e', SKILLBRIDGE_ANYTHING: 'f', SSH_AUTH_SOCK: 'g' };
  const before = { ...process.env };
  Object.assign(process.env, secrets);
  try {
    const env = isolatedEnv('/tmp/x/home');
    for (const key of Object.keys(secrets)) assert.ok(!(key in env), key);
    assert.deepEqual(Object.keys(env).sort(), ['HOME', 'LANG', 'PATH', 'TERM', 'TMPDIR', 'USER', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']);
  } finally { process.env = before; }
});

const rules = { home: '/Users/x "y"', writable: '/tmp/t', programs: ['/Users/x "y"/.local/bin/agent'], port: 4001 };

test('the profile refuses first and allows exceptions afterwards', () => {
  const profile = sandboxProfile(rules);
  const at = text => { const index = profile.indexOf(text); assert.ok(index >= 0, text); return index; };
  assert.ok(at('(deny network*)') < at('(allow network-outbound (remote ip "localhost:4001"))'));
  assert.ok(at('(deny file-read* (subpath "/Users/x \\"y\\""))') < at('(allow file-read* (subpath "/Users/x \\"y\\"/.local/bin/agent"))'));
  assert.ok(at('(deny file-write*)') < at('(allow file-write* (subpath "/tmp/t")'));
  // Other users, other disks and the temporary files of other programs.
  for (const place of ['/Users', '/Volumes', '/private/tmp', '/private/var/folders']) assert.ok(at(`(deny file-read* (subpath "${place}"))`) < at('(allow file-read* (subpath "/tmp/t"))'), place);
  // One file, and not its folder.
  assert.deepEqual(sandboxProfile({ ...rules, toolCache: '/private/var/folders/a/T/xcrun_db' }).split('\n').filter(l => l.includes('xcrun_db')), ['(allow file-read* (literal "/private/var/folders/a/T/xcrun_db"))']);
  at('com.apple.SecurityServer');
  at('(deny lsopen)');
});

test('the network opens for the fake model alone, and for a port of the agent itself if it needs one', () => {
  const allowed = options => sandboxProfile({ ...rules, ...options }).split('\n').filter(l => l.startsWith('(allow network'));
  assert.deepEqual(allowed({}), ['(allow network-outbound (remote ip "localhost:4001"))']);
  assert.deepEqual(allowed({ ownPort: 4002 }), ['(allow network-outbound (remote ip "localhost:4001"))', '(allow network-outbound (remote ip "localhost:4002"))', '(allow network-bind (local ip "localhost:4002"))', '(allow network-inbound (local ip "localhost:4002"))']);
  // Listening on any port does not allow a connection to any port.
  assert.deepEqual(allowed({ listens: true }), ['(allow network-outbound (remote ip "localhost:4001"))', '(allow network-bind (local ip "localhost:*"))', '(allow network-inbound (local ip "localhost:*"))']);
  for (const port of [undefined, '*', 0, 70000, '1"))(allow network*']) assert.throws(() => sandboxProfile({ ...rules, port }), /port/, String(port));
});

test('everything beside an exception in the home folder is on the list of what must stay unreadable', async t => {
  const home = await write(await workspace(t), { '.agent/bin/agent': '', '.agent/auth.json': '', '.agent/bin/other': '', '.ssh/id': '', 'notes.txt': '', '.config/gh/hosts.yml': '' });
  const paths = (await protectedPaths(home, [path.join(home, '.agent/bin/agent')])).map(p => path.relative(home, p).replaceAll('\\', '/')).sort();
  assert.deepEqual(paths, ['.agent/auth.json', '.agent/bin/other', '.config', '.config/gh', '.ssh', 'notes.txt']);
});

const complete = Object.fromEntries(CLAIMS.map(claim => [claim, true]));

test('only a complete and successful canary counts', () => {
  assert.deepEqual(judgeCanary({ code: 0, signal: null, stdout: JSON.stringify(complete) }), CLAIMS);
  const { [CLAIMS[3]]: _, ...missing } = complete;
  const bad = {
    'failed, with good output': { code: 1, signal: null, stdout: JSON.stringify(complete) },
    'killed, with good output': { code: null, signal: 'SIGTERM', stdout: JSON.stringify(complete) },
    'a missing claim': { code: 0, signal: null, stdout: JSON.stringify(missing) },
    'an unknown claim': { code: 0, signal: null, stdout: JSON.stringify({ ...complete, extra: true }) },
    'an empty object': { code: 0, signal: null, stdout: '{}' },
    'no output': { code: 0, signal: null, stdout: '' },
    'a list': { code: 0, signal: null, stdout: '[]' },
    'null': { code: 0, signal: null, stdout: 'null' },
    'text': { code: 0, signal: null, stdout: 'ok' },
    'cut off': { code: 0, signal: null, stdout: JSON.stringify(complete).slice(0, -5) },
    'a truthy value that is not true': { code: 0, signal: null, stdout: JSON.stringify({ ...complete, [CLAIMS[0]]: 'yes' }) },
    'a false claim': { code: 0, signal: null, stdout: JSON.stringify({ ...complete, [CLAIMS[2]]: false }) }
  };
  for (const [name, result] of Object.entries(bad)) assert.throws(() => judgeCanary(result), /canary/i, name);
  assert.throws(() => judgeCanary(bad['a false claim']), new RegExp(CLAIMS[2]));
});

const mac = { skip: process.platform !== 'darwin' && 'needs macOS' };

async function isolated(t, options = {}) {
  const dir = await workspace(t), model = await startFakeModel();
  t.after(() => model.close());
  const isolation = await createIsolation({ writable: dir, commands: [], port: Number(new URL(model.url).port), ...options });
  t.after(() => isolation.dispose());
  return { dir, isolation, profile: await fs.readFile(isolation.profile, 'utf8').catch(() => null) };
}

test('enforced isolation holds against a program that tries to break out', mac, async t => {
  const { isolation, dir } = await isolated(t);
  assert.equal(isolation.enforced, true);
  assert.deepEqual(await isolation.probe(dir), CLAIMS);
});

test('the canary runs under the very profile that the agent gets', mac, async t => {
  const { isolation, dir } = await isolated(t);
  assert.deepEqual(isolation.wrap(['agent', 'x']).slice(0, 3), ['/usr/bin/sandbox-exec', '-f', isolation.profile]);
  assert.ok(!isolation.profile.startsWith(dir), 'an agent must not be able to change the rules of the next one');
  // Each of these is a hole that only this agent would have. The canary has to find it.
  const original = await fs.readFile(isolation.profile, 'utf8');
  const home = await fs.realpath((await import('node:os')).homedir());
  const holes = {
    'your home folder': `(allow file-read* (subpath ${JSON.stringify(home)}))`,
    'other programs': '(allow file-read* (subpath "/private/var/folders") (subpath "/private/tmp"))',
    'another service on this machine': '(allow network-outbound (remote ip "localhost:*"))',
    'outside address': '(allow network-outbound)',
    'written outside': '(allow file-write*)',
    'started outside': '(allow lsopen)',
    clipboard: '(allow mach-lookup (global-name "com.apple.pasteboard.1"))',
    // Two rules protect the keychain, so both have to go before it opens.
    keychain: '(allow mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.security.agent") (global-name "com.apple.secd"))\n' + `(allow file-read* (subpath ${JSON.stringify(home)}))`
  };
  for (const [claim, hole] of Object.entries(holes)) {
    if (claim === 'keychain' && process.env.CI) continue; // The runner's keychain is unlocked differently.
    await fs.writeFile(isolation.profile, `${original}${hole}\n`);
    await assert.rejects(isolation.probe(dir), new RegExp(claim), claim);
  }
  await fs.writeFile(isolation.profile, original);
  assert.deepEqual(await isolation.probe(dir), CLAIMS);
});

test('a canary that cannot run is a failure, not a pass', mac, async t => {
  const { isolation, dir } = await isolated(t);
  await fs.writeFile(isolation.profile, '(version 1)(deny default)');
  await assert.rejects(isolation.probe(dir), /canary/i);
  await fs.writeFile(isolation.profile, 'not a profile');
  await assert.rejects(isolation.probe(dir), /canary/i);
});

test('an agent with ports of its own still cannot reach other services', mac, async t => {
  for (const options of [{ listens: true }, { ownPort: 45871 }]) {
    const { isolation, dir } = await isolated(t, options);
    assert.deepEqual(await isolation.probe(dir), CLAIMS);
  }
});

test('other systems are reported as not enforced', { skip: process.platform === 'darwin' }, async t => {
  assert.equal((await isolated(t)).isolation.enforced, false);
});

test('the fake model records foreign keys and attempts to reach other hosts', async () => {
  const model = await startFakeModel();
  try {
    const post = headers => fetch(model.url + '/v1/messages', { method: 'POST', headers, body: '{}' });
    await post({ 'x-api-key': 'not-a-real-key' });
    assert.deepEqual(model.foreignKeys(), []);
    await post({ authorization: 'Bearer something-else' });
    assert.deepEqual(model.foreignKeys(), ['authorization']);
    assert.ok(!JSON.stringify(model.foreignKeys()).includes('something-else'), 'the key itself is never kept');
    const net = await import('node:net');
    const answer = await new Promise(resolve => { const s = net.connect(Number(new URL(model.url).port), '127.0.0.1', () => s.write('CONNECT api.example.com:443 HTTP/1.1\r\nHost: api.example.com\r\n\r\n')); s.once('data', d => { s.destroy(); resolve(String(d)); }); });
    assert.match(answer, /403/);
    assert.deepEqual(model.contacts(), ['api.example.com']);
  } finally { await model.close(); }
});
