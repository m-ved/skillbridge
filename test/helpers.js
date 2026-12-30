import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convert } from '../src/index.js';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const example = name => path.join(ROOT, 'examples', name);

export async function workspace(t) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-test-')));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Write `{ path: content }` below a folder. Shell scripts become executable. */
export async function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, { mode: name.endsWith('.sh') ? 0o755 : 0o644 });
  }
  return dir;
}

export const skillText = (body = 'Do a thing.', fields = '', name = 'demo') => `---\nname: ${name}\ndescription: A test skill.\n${fields && fields + '\n'}---\n${body}\n`;

/** Convert one skill for one target and return the pieces that tests look at. */
export async function convertOne(t, files, { source = 'claude-code', target = 'codex' } = {}) {
  const dir = path.join(await workspace(t), 'demo');
  await write(dir, typeof files === 'string' ? { 'SKILL.md': files } : files);
  const { outputs, report } = await convert(dir, { source, targets: [target] });
  if (!outputs.length) throw new Error(report.failures[0].error);
  const [output] = outputs, [skill] = report.skills;
  const findings = [...skill.diagnostics, ...output.diagnostics];
  return {
    output, report, skill, findings,
    text: output.files.find(f => f.path === 'SKILL.md').data.toString('utf8'),
    paths: output.files.map(f => f.path),
    file: name => output.files.find(f => f.path === name)?.data.toString('utf8'),
    codes: findings.map(d => d.code),
    warnings: findings.filter(d => d.severity === 'warning').map(d => d.code)
  };
}
