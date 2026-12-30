// Documentation is part of the product: links must resolve and claims must match the code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { CAPABILITIES } from '../src/capabilities.js';
import { segment } from '../src/markdown.js';
import { PLATFORMS, TARGETS, VERSION } from '../src/index.js';
import { ROOT } from './helpers.js';

const read = file => fs.readFile(path.join(ROOT, file), 'utf8');

test('relative links in the documentation resolve', async () => {
  const files = [...(await fs.readdir(ROOT)), ...(await fs.readdir(path.join(ROOT, 'docs'))).map(f => 'docs/' + f)].filter(f => f.endsWith('.md'));
  for (const file of files) {
    for (const { kind, content } of segment(await read(file))) {
      if (kind !== 'link' || /^(?:https?:|#)/.test(content)) continue;
      await assert.doesNotReject(fs.access(path.join(ROOT, path.dirname(file), content.split('#')[0])), `${file} -> ${content}`);
    }
  }
});

test('every platform and the current version are documented', async () => {
  const [compatibility, readme, changelog] = await Promise.all(['docs/compatibility.md', 'README.md', 'CHANGELOG.md'].map(read));
  for (const id of TARGETS) {
    assert.ok(compatibility.includes('| `' + id + '` |'), id);
    assert.ok(readme.includes('| ' + PLATFORMS[id].label + ' |'), PLATFORMS[id].label);
  }
  assert.ok(changelog.includes('## ' + VERSION));
});

test('the README shows real output', async () => {
  const shown = (await read('README.md')).match(/```diff\n([\s\S]*?)```/)[1].split('\n').filter(l => /^[+-]/.test(l));
  const real = execFileSync(process.execPath, ['src/cli.js', 'diff', 'examples/claude-code/release-kit', '--target', 'codex'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(l => /^[+-]/.test(l));
  assert.deepEqual(shown, real);
});

test('platform files are complete and use known names', () => {
  const settings = ['manualOnly', 'userInvocable', 'argumentHint', 'argumentNames', 'whenToUse', 'paths', 'disallowedTools', 'model', 'effort', 'context', 'agent', 'background', 'hooks', 'shell', 'icon', 'color'];
  for (const [id, p] of Object.entries(PLATFORMS)) {
    assert.equal(p.id, id);
    assert.match(p.checked, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(p.label && p.docs.length && p.docs.every(d => d.startsWith('https://')) && p.skillDirs.project && p.skillDirs.user, id);
    for (const [capability, tool] of Object.entries(p.tools)) {
      assert.ok(Object.hasOwn(CAPABILITIES, capability), `${id}: ${capability}`);
      assert.ok(tool.emit === null || typeof tool.emit === 'string', `${id}: ${capability}`);
    }
    for (const key of Object.keys(p.fields)) assert.ok(settings.includes(key), `${id}: ${key}`);
  }
});
