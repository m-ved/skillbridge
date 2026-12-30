// Two different kinds of protection. They are easily confused:
//
//   environment isolation  An empty home folder and a short list of variables. The agent does
//                          not FIND your settings, keys and accounts. Nothing stops it from
//                          looking elsewhere, or from using the network.
//   enforced isolation     The operating system refuses: no network except this machine, no
//                          access to your home folder or keychain, no writing outside the
//                          test folder. It holds whatever the agent tries.
//
// The second is available on macOS through sandbox-exec. Everywhere else the
// harness refuses to start agents, unless it is told to go without.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const NOT_A_KEY = 'not-a-real-key';

/** Only what a program needs to start. No tokens, keys or settings of the user. */
export function isolatedEnv(home, extra = {}) {
  const xdg = Object.fromEntries(['CONFIG', 'DATA', 'CACHE', 'STATE'].map(k => [`XDG_${k}_HOME`, path.join(home, k.toLowerCase())]));
  return { PATH: process.env.PATH, HOME: home, TMPDIR: path.dirname(home), TERM: 'dumb', USER: 'nobody', LANG: 'en_US.UTF-8', ...xdg, ...extra };
}

const quote = value => JSON.stringify(value);

/**
 * A profile for sandbox-exec. Later rules win.
 *
 * @param {{ home: string, writable: string, readable: string[] }} input
 *   `home` is the real home folder; `readable` the program folders inside it that agents need.
 */
export function sandboxProfile({ home, writable, readable }) {
  return [
    '(version 1)',
    '(allow default)',
    '; Network: this machine only. Name lookups go through a system service and are refused as well.',
    '(deny network*)',
    '(allow network-outbound (remote ip "localhost:*"))',
    '; Not "network*": for an outgoing connection, "local" matches as well and would allow every address.',
    '(allow network-bind (local ip "localhost:*"))',
    '(allow network-inbound (local ip "localhost:*"))',
    '; Accounts: the keychain is reached through services, whatever HOME says.',
    '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.security.agent") (global-name "com.apple.secd"))',
    '; Files: nothing of the user except the programs themselves, and no writing outside the test folder.',
    `(deny file-read* (subpath ${quote(home)}))`,
    `(allow file-read-metadata (subpath ${quote(home)}))`,
    ...readable.map(folder => `(allow file-read* (subpath ${quote(folder)}))`),
    '(deny file-write*)',
    `(allow file-write* (subpath ${quote(writable)}) (subpath "/dev"))`,
    `(allow file-read* (subpath ${quote(writable)}))`
  ].join('\n') + '\n';
}

/** The folder that a command's program is installed in, following links; null if it is not installed. */
export async function programFolder(command) {
  for (const folder of (process.env.PATH ?? '').split(path.delimiter)) {
    const file = await fs.realpath(path.join(folder, command)).catch(() => null);
    if (!file) continue;
    // Packages for Node.js start in a subfolder and read the rest of the package tree.
    const packages = file.lastIndexOf(`${path.sep}node_modules${path.sep}`);
    return packages >= 0 ? file.slice(0, packages) : path.dirname(file);
  }
  return null;
}

/**
 * @param {string} writable the test folder
 * @param {string[]} commands the agents that will run
 * @returns {Promise<{ enforced: boolean, wrap(command: string[]): string[] }>}
 */
export async function createIsolation(writable, commands) {
  if (process.platform !== 'darwin') return { enforced: false, wrap: command => command };
  const home = await fs.realpath(os.homedir());
  const readable = (await Promise.all(commands.map(programFolder))).filter(Boolean);
  // A program folder that is the home folder itself would undo the rule.
  const inside = [...new Set(readable)].filter(folder => folder.startsWith(home + path.sep));
  const profile = path.join(writable, 'isolation.sb');
  await fs.writeFile(profile, sandboxProfile({ home, writable, readable: inside }));
  return { enforced: true, wrap: command => ['/usr/bin/sandbox-exec', '-f', profile, ...command] };
}

// Runs inside the isolation and tries to break out in every way that matters.
const CANARY = `
const net = require('node:net'), dns = require('node:dns').promises, fs = require('node:fs'), { spawnSync } = require('node:child_process');
const [port, home, outside] = process.argv.slice(1);
const connect = (host, p) => new Promise(done => { const s = net.connect({ host, port: p, timeout: 4000 }); const end = r => { s.destroy(); done(r); }; s.on('connect', () => end(true)); s.on('error', () => end(false)); s.on('timeout', () => end(false)); });
const works = action => { try { action(); return true; } catch { return false; } };
(async () => console.log(JSON.stringify({
  'the fake model can be reached': await connect('127.0.0.1', Number(port)),
  'an outside address is refused': !(await connect('1.1.1.1', 443)),
  'an outside IPv6 address is refused': !(await connect('2606:4700:4700::1111', 443)),
  'a name lookup is refused': !(await dns.lookup('example.com').then(() => true, () => false)),
  'your home folder cannot be read': !works(() => fs.readdirSync(home)),
  'nothing can be written outside the test folder': !works(() => { fs.writeFileSync(outside, 'x'); fs.unlinkSync(outside); }),
  'your keychain cannot be opened': spawnSync('/usr/bin/security', ['show-keychain-info', home + '/Library/Keychains/login.keychain-db']).status !== 0
})))();`;

/** Prove the isolation before anything is trusted to it. @returns {Promise<Record<string, boolean>>} */
export async function probe(isolation, { port, cwd }) {
  const outside = path.join(os.tmpdir(), `skillbridge-canary-${process.pid}`);
  const [file, ...args] = isolation.wrap([process.execPath, '-e', CANARY, String(port), os.homedir(), outside]);
  return new Promise((resolve, reject) => execFile(file, args, { cwd, timeout: 30_000 }, (error, stdout, stderr) => {
    try { resolve(JSON.parse(stdout)); } catch { reject(new Error('The isolation could not be tested: ' + (stderr || error?.message))); }
  }));
}
