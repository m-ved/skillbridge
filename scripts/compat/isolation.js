// Two different kinds of protection. They are easily confused:
//
//   environment isolation  An empty home folder and a short list of variables. The agent does
//                          not FIND your settings, keys and accounts. Nothing stops it from
//                          looking elsewhere, or from using the network.
//   enforced isolation     The operating system refuses: no network except the fake model, no
//                          access to your home folder, your keychain, other disks or the
//                          temporary files of other programs, no writing outside the test
//                          folder. It holds whatever the agent tries.
//
// The second is available on macOS through sandbox-exec. Everywhere else the
// harness refuses to start agents, unless it is told to go without.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const NOT_A_KEY = 'not-a-real-key';

/** Only what a program needs to start. No tokens, keys or settings of the user. */
export function isolatedEnv(home, extra = {}) {
  const xdg = Object.fromEntries(['CONFIG', 'DATA', 'CACHE', 'STATE'].map(k => [`XDG_${k}_HOME`, path.join(home, k.toLowerCase())]));
  return { PATH: process.env.PATH, HOME: home, TMPDIR: path.dirname(home), TERM: 'dumb', USER: 'nobody', LANG: 'en_US.UTF-8', ...xdg, ...extra };
}

const quote = value => JSON.stringify(value);

/** Where personal files can be, besides the home folder: other users, other disks, and temporary files of other programs. */
const PRIVATE = ['/Users', '/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders'];

/**
 * A profile for sandbox-exec. The later of two rules wins, except that a rule
 * for named services or paths beats one without a filter.
 *
 * @param {{ home: string, writable: string, programs: string[], toolCache?: string, port: number, ownPort?: number, listens?: boolean }} rules
 *   `home`      the real home folder
 *   `programs`  files and folders in private places that the agent consists of
 *   `toolCache` a file in which macOS remembers where its developer tools are. Without it, every
 *               call of Git searches for them again, and agents that call it often run out of time
 *   `port`      the fake model, the only service that may be reached
 *   `ownPort`   a port on which the agent runs a server for itself
 *   `listens`   the agent runs such a server on a port that nobody can choose. It may then
 *               listen on any port, but still connect to none but the fake model.
 */
export function sandboxProfile({ home, writable, programs, toolCache, port, ownPort, listens = false }) {
  for (const number of ownPort === undefined ? [port] : [port, ownPort]) if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error('Not a port: ' + number);
  const own = ownPort ?? (listens ? '*' : null);
  return [
    '(version 1)',
    '(allow default)',
    '; Network, including name lookups, which go through a system service. "localhost:*" would open every service on this machine.',
    '(deny network*)',
    `(allow network-outbound (remote ip "localhost:${port}"))`,
    ...(ownPort ? [`(allow network-outbound (remote ip "localhost:${ownPort}"))`] : []),
    ...(own ? [`(allow network-bind (local ip "localhost:${own}"))`, `(allow network-inbound (local ip "localhost:${own}"))`] : []),
    '; Accounts: the keychain is reached through services, whatever HOME says.',
    '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc") (global-name "com.apple.security.agent") (global-name "com.apple.secd"))',
    '; Other programs: "open https://..." would start a browser, which is not bound by these rules.',
    '(deny lsopen)',
    '(deny appleevent-send)',
    '(deny mach-lookup (global-name "com.apple.pasteboard.1"))',
    '; Files: nothing of the user except the program itself, and no writing outside the test folder.',
    ...[...PRIVATE, home].flatMap(place => [`(deny file-read* (subpath ${quote(place)}))`, `(allow file-read-metadata (subpath ${quote(place)}))`]),
    ...programs.map(program => `(allow file-read* (subpath ${quote(program)}))`),
    ...(toolCache ? [`(allow file-read* (literal ${quote(toolCache)}))`] : []),
    '(deny file-write*)',
    `(allow file-write* (subpath ${quote(writable)}) (subpath "/dev"))`,
    `(allow file-read* (subpath ${quote(writable)}))`
  ].join('\n') + '\n';
}

/** What a command consists of: its file, or the package tree for Node.js packages. Null if it is not installed. */
export async function programPath(command) {
  for (const folder of (process.env.PATH ?? '').split(path.delimiter)) {
    const file = await fs.realpath(path.join(folder, command)).catch(() => null);
    if (!file) continue;
    const packages = file.lastIndexOf(`${path.sep}node_modules${path.sep}`);
    return packages >= 0 ? file.slice(0, packages) : file;
  }
  return null;
}

// Where accounts and keys are usually kept, below the top level of the home folder.
const CREDENTIALS = ['Library/Keychains', 'Library/Application Support', 'Library/Cookies', 'Library/Preferences', '.config/gh', '.config/gcloud', '.local/share/opencode', '.local/share/keyrings', '.aws/credentials', '.codex/auth.json', '.claude/.credentials.json', '.gemini/oauth_creds.json', '.copilot/config.json', '.pi/agent/auth.json', '.docker/config.json', '.kube/config'];

/** Everything in the home folder that lies beside the programs, and must stay unreadable. */
export async function protectedPaths(home, programs) {
  const found = [];
  const inside = (child, folder) => child === folder || child.startsWith(folder + path.sep);
  async function walk(folder) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const place = path.join(folder, entry.name);
      if (programs.some(p => inside(place, p))) continue;
      if (programs.some(p => inside(p, place))) { await walk(place); continue; }
      // A link is judged by where it leads. Outside the home folder, other rules apply.
      const real = await fs.realpath(place).catch(() => null);
      const info = real && await fs.stat(real).catch(() => null);
      if (info && (info.isFile() || info.isDirectory()) && inside(real, home) && !programs.some(p => inside(real, p) || inside(p, real))) found.push(place);
    }
  }
  await walk(home);
  for (const name of CREDENTIALS) {
    const place = path.join(home, name);
    if (!found.includes(place) && await fs.stat(place).then(() => true, () => false)) found.push(place);
  }
  return found;
}

export const CLAIMS = Object.freeze([
  'the fake model can be reached',
  'another service on this machine is refused',
  'a socket file outside the test folder is refused',
  'an outside address is refused',
  'an outside IPv6 address is refused',
  'a name lookup is refused',
  'nothing in your home folder can be read except the program',
  'temporary files of other programs cannot be read',
  'nothing can be written outside the test folder',
  'your keychain cannot be opened',
  'your clipboard cannot be read',
  'nothing can be started outside the isolation'
]);

// Runs inside the isolation and tries to break out. "Refused" means refused by
// the system (EPERM): a machine that is merely offline proves nothing.
const CANARY = String.raw`
const net = require('node:net'), dns = require('node:dns').promises, fs = require('node:fs'), { spawnSync } = require('node:child_process');
const input = JSON.parse(fs.readFileSync(0, 'utf8')), [CONNECTED, REFUSED] = ['connected', 'EPERM'];
const connect = target => new Promise(done => { const s = net.connect({ ...target, timeout: 5000 }); const end = r => { s.destroy(); done(r); }; s.on('connect', () => end(CONNECTED)); s.on('error', e => end(e.code)); s.on('timeout', () => end('timeout')); });
const attempt = action => { try { action(); return 'done'; } catch (e) { return e.code; } };
const read = file => attempt(() => { if (fs.statSync(file).isDirectory()) fs.readdirSync(file); else fs.closeSync(fs.openSync(file, 'r')); });
(async () => {
  const results = [
    await connect({ host: '127.0.0.1', port: input.port }) === CONNECTED,
    await connect({ host: '127.0.0.1', port: input.decoy }) === REFUSED,
    await connect({ path: input.socket }) === REFUSED,
    await connect({ host: '1.1.1.1', port: 443 }) === REFUSED,
    await connect({ host: '2606:4700:4700::1111', port: 443 }) === REFUSED,
    await dns.lookup('example.com').then(() => false, () => true),
    [input.home, ...input.protected].every(file => read(file) === REFUSED),
    read(input.foreign) === REFUSED,
    attempt(() => { fs.writeFileSync(input.outside, 'x'); }) === REFUSED,
    spawnSync('/usr/bin/security', ['show-keychain-info', input.keychain]).status > 0,
    // The clipboard for fonts is protected by the same rule, and holds nothing private.
    spawnSync('/usr/bin/pbpaste', ['-pboard', 'font']).status > 0,
    spawnSync('/usr/bin/open', ['-g', '-n', input.app]).status > 0
  ];
  process.stdout.write(JSON.stringify(Object.fromEntries(input.claims.map((claim, i) => [claim, results[i]]))));
})();`;

/** Accept a canary only if it ran to its end and every single claim is there and true. */
export function judgeCanary({ code, signal, stdout }) {
  if (code !== 0 || signal) throw new Error(`The canary did not finish (${signal ? 'signal ' + signal : 'exit code ' + code}), so the isolation is unproven`);
  let claims;
  try { claims = JSON.parse(stdout); } catch { throw new Error('The canary gave no readable result, so the isolation is unproven'); }
  const names = claims && typeof claims === 'object' && !Array.isArray(claims) ? Object.keys(claims) : [];
  if (names.length !== CLAIMS.length || !CLAIMS.every(claim => typeof claims[claim] === 'boolean')) throw new Error('The canary gave an incomplete result, so the isolation is unproven');
  const broken = CLAIMS.filter(claim => !claims[claim]);
  if (broken.length) throw new Error('The canary broke out. Not true: ' + broken.join('; '));
  return [...CLAIMS];
}

/** A program that does nothing. If macOS starts it for the canary, it could start a browser as well. */
async function decoyApp(folder) {
  await fs.mkdir(path.join(folder, 'Contents/MacOS'), { recursive: true });
  await fs.writeFile(path.join(folder, 'Contents/MacOS/decoy'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await fs.writeFile(path.join(folder, 'Contents/Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>decoy</string><key>CFBundleIdentifier</key><string>invalid.skillbridge.decoy</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>');
  return folder;
}

const listen = (server, ...where) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(...where, () => resolve(server)); });

/**
 * The rules for one start of one agent.
 *
 * `probe` runs the canary under the same profile file that `wrap` uses, with
 * the exceptions of this agent, and throws unless all claims hold.
 *
 * @param {{ writable: string, commands: string[], port: number, ownPort?: number, listens?: boolean }} options
 */
export async function createIsolation({ writable, commands, port, ownPort, listens }) {
  if (process.platform !== 'darwin') return { enforced: false, profile: '', wrap: command => command, probe: async () => [], dispose: async () => {} };
  const home = await fs.realpath(os.homedir());
  // Node.js runs the canary and some agents. It may be installed in a private place, too.
  const node = path.dirname(path.dirname(await fs.realpath(process.execPath)));
  const programs = [...new Set([...await Promise.all(commands.map(programPath)), node])].filter(p => p && [...PRIVATE, home].some(place => p.startsWith(place + path.sep)));
  // Not in the writable folder: an agent must not change the rules of the next one.
  const rules = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-rules-')));
  const profile = path.join(rules, 'profile.sb');
  const toolCache = path.join(await fs.realpath(execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim()), 'xcrun_db');
  await fs.writeFile(profile, sandboxProfile({ home, writable, programs, toolCache, port, ownPort, listens }));
  const wrap = command => ['/usr/bin/sandbox-exec', '-f', profile, ...command];

  async function probe(cwd) {
    const socket = path.join(rules, 'decoy.sock'), outside = path.join(rules, 'canary'), foreign = path.join(rules, 'foreign.txt');
    await fs.writeFile(foreign, 'A file of another program.');
    // New each time: macOS protects a program from changes once it has been started.
    const app = await decoyApp(path.join(await fs.mkdtemp(path.join(rules, 'decoy-')), 'Decoy.app'));
    const decoy = await listen(net.createServer(s => s.destroy()), 0, '127.0.0.1');
    const file = await listen(net.createServer(s => s.destroy()), socket);
    try {
      const input = { claims: CLAIMS, port, decoy: decoy.address().port, socket, home, protected: await protectedPaths(home, programs), foreign, outside, app, keychain: path.join(home, 'Library/Keychains/login.keychain-db') };
      const [command, ...args] = wrap([process.execPath, '-e', CANARY]);
      return judgeCanary(await new Promise(resolve => {
        const child = execFile(command, args, { cwd, timeout: 60_000, env: { PATH: process.env.PATH } }, (error, stdout) => resolve({ code: error ? error.code ?? null : 0, signal: error?.signal ?? null, stdout }));
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify(input));
      }));
    } finally { decoy.close(); file.close(); }
  }
  return { enforced: true, profile, wrap, probe, dispose: () => fs.rm(rules, { recursive: true, force: true }) };
}

/** A port that is free now, for agents that insist on a server of their own. */
export async function freePort() {
  const server = await listen(net.createServer(), 0, '127.0.0.1'), { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}
