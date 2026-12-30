// Load converted examples in the coding agents installed on this machine.
//
//   npm run verify:hosts
//
// This is evidence that a host FINDS a skill and applies its invocation policy.
// It is not evidence that a model follows the instructions. Only offline debug
// commands are used, each with an empty temporary home folder, so there are no
// model calls, no costs and no access to your own configuration.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convert, PLATFORMS } from '../src/index.js';

const EXAMPLE = fileURLToPath(new URL('../examples/claude-code/release-kit', import.meta.url));
const MANUAL = 'ship-release', AUTOMATIC = 'write-notes';

const HOSTS = {
  codex: {
    command: ['codex', 'debug', 'prompt-input', 'hello'],
    version: ['codex', '--version'],
    check(output) {
      const start = output.lastIndexOf('<skills_instructions>');
      const listed = output.slice(start);
      return [
        ['lists the automatic skill', start >= 0 && listed.includes(AUTOMATIC)],
        ['does not offer the manual-only skill to the model', start >= 0 && !listed.includes(MANUAL)]
      ];
    }
  },
  opencode: {
    command: ['opencode', 'debug', 'skill', '--pure'],
    version: ['opencode', '--version'],
    check(output) {
      const skills = JSON.parse(output.slice(output.indexOf('[')));
      return [AUTOMATIC, MANUAL].map(name => [`loads ${name}`, skills.some(s => s.name === name && s.content.length > 0)]);
    }
  },
  'claude-code': {
    command: ['claude', 'plugin', 'validate', '--strict', PLATFORMS['claude-code'].skillDirs.project],
    version: ['claude', '--version'],
    check: output => [['passes "claude plugin validate --strict"', /Validation passed/.test(output)]]
  }
};

const run = ([file, ...args], options = {}) => new Promise(resolve => {
  const child = execFile(file, args, { timeout: 60_000, maxBuffer: 32 * 1024 * 1024, ...options }, (error, stdout, stderr) => resolve({ missing: error?.code === 'ENOENT', failed: !!error, stdout, stderr }));
  child.stdin?.end();
});

async function verify(target, host) {
  const version = await run(host.version);
  if (version.missing) return { target, skipped: true, lines: [`${target}: not installed, skipped`] };
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-host-')));
  try {
    const home = path.join(base, 'home'), project = path.join(base, 'project');
    await fs.mkdir(path.join(home, '.codex'), { recursive: true });
    const { outputs } = await convert(EXAMPLE, { targets: [target] });
    for (const { name, files } of outputs) {
      for (const file of files) {
        const place = path.join(project, PLATFORMS[target].skillDirs.project, name, file.path);
        await fs.mkdir(path.dirname(place), { recursive: true });
        await fs.writeFile(place, file.data);
      }
    }
    // Hosts look for skills from the repository root.
    await run(['git', 'init', '--quiet'], { cwd: project });
    const env = {
      PATH: process.env.PATH, HOME: home, TMPDIR: base, CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
      ...Object.fromEntries(['CONFIG', 'DATA', 'CACHE', 'STATE'].map(k => [`XDG_${k}_HOME`, path.join(home, k.toLowerCase())]))
    };
    const result = await run(host.command, { cwd: project, env });
    let checks;
    try { checks = host.check(result.stdout); } catch (error) { checks = [[`output could be read (${error.message}; ${result.stderr.trim().split('\n').pop()})`, false]]; }
    return { target, ok: checks.every(([, ok]) => ok), lines: [`${target}: ${version.stdout.trim().split('\n')[0]}`, ...checks.map(([label, ok]) => `  ${ok ? 'ok  ' : 'FAIL'} ${label}`)] };
  } finally { await fs.rm(base, { recursive: true, force: true, maxRetries: 3 }); }
}

const results = await Promise.all(Object.entries(HOSTS).map(([target, host]) => verify(target, host)));
console.log(results.flatMap(r => r.lines).join('\n'));
if (results.some(r => !r.skipped && !r.ok)) process.exitCode = 1;
