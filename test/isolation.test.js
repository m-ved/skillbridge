import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { startFakeModel } from '../scripts/compat/fake-model.js';
import { createIsolation, isolatedEnv, probe, sandboxProfile } from '../scripts/compat/isolation.js';
import { workspace } from './helpers.js';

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

test('the profile refuses first and allows exceptions afterwards, because later rules win', () => {
  const profile = sandboxProfile({ home: '/Users/x "y"', writable: '/tmp/t', readable: ['/Users/x "y"/.local/bin'] });
  const at = text => { const index = profile.indexOf(text); assert.ok(index >= 0, text); return index; };
  assert.ok(at('(deny network*)') < at('(allow network-outbound (remote ip "localhost:*"))'));
  assert.ok(!/\(allow network\*/.test(profile), 'this form would allow outgoing connections to any address');
  assert.ok(at('(deny file-read* (subpath "/Users/x \\"y\\""))') < at('(allow file-read* (subpath "/Users/x \\"y\\"/.local/bin"))'));
  assert.ok(at('(deny file-write*)') < at('(allow file-write* (subpath "/tmp/t")'));
  at('com.apple.SecurityServer');
});

test('enforced isolation holds against a program that tries to break out', { skip: process.platform !== 'darwin' && 'needs macOS' }, async t => {
  const dir = await workspace(t), model = await startFakeModel();
  try {
    const isolation = await createIsolation(dir, []);
    assert.equal(isolation.enforced, true);
    for (const [claim, holds] of Object.entries(await probe(isolation, { port: new URL(model.url).port, cwd: dir }))) assert.ok(holds, claim);
  } finally { await model.close(); }
});

test('the probe notices when there is no enforcement', async t => {
  const dir = await workspace(t), model = await startFakeModel();
  try {
    const result = await probe({ wrap: command => command }, { port: new URL(model.url).port, cwd: dir });
    assert.equal(result['the fake model can be reached'], true);
    // These two do not depend on whether this machine is online.
    assert.equal(result['your home folder cannot be read'], false);
    assert.equal(result['nothing can be written outside the test folder'], false);
  } finally { await model.close(); }
});

test('other systems are reported as not enforced', { skip: process.platform === 'darwin' }, async t => {
  assert.equal((await createIsolation(await workspace(t), [])).enforced, false);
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
