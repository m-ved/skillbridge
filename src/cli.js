#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compileSkill, inspectSkill } from './compiler.js';
import { TARGETS } from './platforms.js';
import { validateMetadata } from './format.js';

const help = `SkillBridge v0.1.0 — portable agent skill compiler

Usage:
  skillbridge inspect <skill-directory|SKILL.md> [--source PLATFORM]
  skillbridge convert <skill-directory|SKILL.md> --output <new-directory>
      [--source PLATFORM] [--targets universal,codex,...] [--dry-run] [--strict]
  skillbridge validate <skill-directory|SKILL.md>
  skillbridge targets

Platforms: ${TARGETS.join(', ')}
Use --source auto (default) to detect the input. Conversion never runs source scripts.
`;

async function main(args) {
  const command = args.shift();
  if (!command || command === '--help' || command === '-h' || command === 'help') { console.log(help); return; }
  if (command === '--version') { console.log('0.1.0'); return; }
  if (command === 'targets') { console.log(TARGETS.join('\n')); return; }
  if (!['inspect', 'convert', 'validate'].includes(command)) throw new Error('Unknown command: ' + command);
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    source: { type: 'string', default: 'auto' },
    targets: { type: 'string' },
    output: { type: 'string', short: 'o' },
    'dry-run': { type: 'boolean' },
    strict: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' }
  }});
  if (values.help) { console.log(help); return; }
  if (positionals.length !== 1) throw new Error('Provide exactly one source skill directory or SKILL.md');
  const input = positionals[0];
  if (command === 'inspect' || command === 'validate') {
    const info = await inspectSkill(input, { source: values.source });
    if (command === 'validate') {
      validateMetadata(info.parsed.attributes, { folderName: path.basename(info.root) });
      console.log('Valid Agent Skills metadata: ' + info.parsed.attributes.name);
      return;
    }
    console.log(JSON.stringify({ skill: info.parsed.attributes.name, source: info.detected, diagnostics: info.normalized.warnings, files: info.files.map(f => f.path) }, null, 2));
    return;
  }
  const targets = values.targets ? values.targets.split(',').map(s => s.trim()) : TARGETS;
  const options = { source: values.source, targets, output: values.output, dryRun: values['dry-run'] };
  if (values.strict) {
    const preview = await compileSkill(input, { ...options, dryRun: true });
    if (preview.report.diagnostics.length) {
      console.log(JSON.stringify(preview.report, null, 2));
      throw new Error('Strict conversion blocked: review the diagnostics first');
    }
  }
  const result = await compileSkill(input, options);
  console.log(JSON.stringify(result.report, null, 2));
  if (result.output) console.error('Exported to ' + result.output);
}

main(process.argv.slice(2)).catch(error => { console.error('skillbridge: ' + error.message); process.exitCode = 1; });
