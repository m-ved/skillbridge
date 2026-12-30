// Compares the page with the command line on real repositories, over the network.
//
//   node scripts/playground/live.js [owner/repo/folder ...]
//
// Not part of the tests, because it depends on GitHub. Both read the same commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { convert, TARGETS } from '../../src/index.js';
import { parseGitHubSource } from '../../src/sources/github.js';
import { build } from './build.js';
import { openBrowser } from './chrome.js';
import { serve } from './serve.js';

const SOURCES = ['obra/superpowers/skills', 'anthropics/skills/skills', 'garrytan/gstack/guard'];
const hash = data => createHash('sha256').update(data).digest('hex');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-live-'));
await build(path.join(dir, 'dist'));
const site = await serve(path.join(dir, 'dist')), browser = await openBrowser(), page = await browser.page(site.url, { github: 'live' });
let same = true;
for (const given of process.argv.length > 2 ? process.argv.slice(2) : SOURCES) {
  const { owner, repo, path: folder } = parseGitHubSource(given), commit = execFileSync('git', ['ls-remote', `https://github.com/${owner}/${repo}.git`, 'HEAD'], { encoding: 'utf8' }).split('\t')[0], source = `${owner}/${repo}${folder && '/' + folder}@${commit}`;
  const cli = await convert(source, { targets: TARGETS }), files = cli.outputs.flatMap(o => o.files.map(f => `${o.target}/${o.name}/${f.path} ${hash(f.data)}`)).sort();
  const web = await page.run(`(async () => {
    const { Engine } = await import('./engine/client.js'), engine = new Engine(), started = performance.now();
    try { const { report } = await engine.run('open', ${JSON.stringify({ source, targets: TARGETS })}); return { report: JSON.stringify(report), files: report.skills.flatMap(s => s.outputs.flatMap(o => o.files.map(f => o.target + '/' + s.name + '/' + f.path + ' ' + f.sha256))).sort(), seconds: (performance.now() - started) / 1000 }; } catch (e) { return { error: e.message }; } finally { engine.stop(); }
  })()`);
  const equal = web.report === JSON.stringify(cli.report) && web.files.join() === files.join();
  same &&= equal;
  console.log(`${equal ? 'same     ' : 'DIFFERENT'} ${source}: ${cli.report.summary.skills} skills, ${files.length} files${web.error ? `: ${web.error}` : `, ${web.seconds.toFixed(1)} s in the browser`}`);
}
await browser.close();
await site.close();
await fs.rm(dir, { recursive: true, force: true });
process.exitCode = same ? 0 : 1;
