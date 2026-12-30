// Syntax-check every JavaScript file without running it.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = ['src', 'test', 'scripts', 'playground'].flatMap(dir => readdirSync(root + dir, { recursive: true }).filter(f => f.endsWith('.js') && !f.startsWith('dist')).map(f => `${root}${dir}/${f}`));
for (const file of files) execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
console.log(`${files.length} files parsed`);
