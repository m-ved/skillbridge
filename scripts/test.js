// Runs the tests. Those in a browser come last and alone: they keep the whole
// computer busy, and some of the others check how long something takes.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), all = readdirSync(root + 'test').filter(f => f.endsWith('.test.js')).sort(), inBrowser = f => f.includes('-browser.');
let failed = false;
for (const files of [all.filter(f => !inBrowser(f)), all.filter(inBrowser)]) {
  const { status } = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files.map(f => 'test/' + f)], { cwd: root, stdio: 'inherit' });
  if (status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
