// Complete expected output for the examples. After an intended change, run
//   npm run test:update-golden
// and review the diff: it is what users will see.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { convert, writeExport } from '../src/index.js';
import { example, ROOT, workspace } from './helpers.js';

const GOLDEN = path.join(ROOT, 'test/golden');
const CASES = { 'claude-code/release-kit': 'release-kit', 'claude-code/review-gate': 'review-gate', 'cursor/review-loop': 'review-loop' };
const TARGETS = ['universal', 'claude-code', 'cursor', 'codex', 'gemini-cli'];

async function contents(dir) {
  const files = {};
  for (const entry of await fs.readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    // The report repeats the compiler version, so it would change with every release.
    if (entry.name !== 'conversion-report.json') files[path.relative(dir, file).replaceAll('\\', '/')] = await fs.readFile(file, 'utf8');
  }
  return files;
}

for (const [source, name] of Object.entries(CASES)) {
  test(`golden: ${source}`, async t => {
    const out = await writeExport(await convert(example(source), { targets: TARGETS }), path.join(await workspace(t), 'out'));
    const expected = path.join(GOLDEN, name);
    if (process.env.UPDATE_GOLDEN) {
      await fs.rm(expected, { recursive: true, force: true });
      await fs.cp(out, expected, { recursive: true, filter: f => path.basename(f) !== 'conversion-report.json' });
    }
    assert.deepEqual(await contents(out), await contents(expected));
  });
}
