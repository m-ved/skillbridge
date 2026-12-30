#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { convert, inspect, validate, VERSION, writeExport } from './compile.js';
import { unifiedDiff } from './diff.js';
import { PLATFORMS, TARGETS } from './platforms/index.js';
import { printable, renderReport, renderTargets } from './report.js';

const HELP = `SkillBridge ${VERSION} - compile agent skills for other coding agents

Usage:
  skillbridge inspect  <source>                    What a skill needs, and how each target copes
  skillbridge diff     <source> --target <target>  Preview the changes to SKILL.md
  skillbridge convert  <source> [options]          Write converted skills to a new folder
  skillbridge validate <source>                    Check against the Agent Skills specification
  skillbridge targets                              Supported platforms

Source:
  ./folder                       one skill, or a folder that contains several
  owner/repo[/path][@ref]        a GitHub repository, read without a checkout
  https://github.com/owner/repo/tree/ref/path

Options:
  -t, --targets <a,b,...>   ${TARGETS.join(', ')}, or all
                            (default: universal)
      --universal           add the universal target
  -s, --source <platform>   what the skill was written for (default: auto)
      --skill <name>        only this skill; repeatable
  -o, --output <folder>     must not exist yet (default: ./skillbridge-out)
      --dry-run             report without writing
      --strict              fail, and write nothing, if anything needs review
      --json                machine-readable report on standard output
  -h, --help
  -v, --version

SkillBridge never runs anything it finds in a skill.
`;

const OPTIONS = {
  source: { type: 'string', short: 's', default: 'auto' },
  targets: { type: 'string', short: 't' },
  target: { type: 'string' },
  universal: { type: 'boolean' },
  skill: { type: 'string', multiple: true },
  output: { type: 'string', short: 'o', default: 'skillbridge-out' },
  'dry-run': { type: 'boolean' },
  strict: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' }
};

/** @returns {Promise<number>} exit code */
async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS });
  const [command, input, ...rest] = positionals;
  if (values.version) { console.log(VERSION); return 0; }
  if (values.help || !command || command === 'help') { console.log(HELP); return 0; }
  if (command === 'targets') { console.log(values.json ? JSON.stringify(TARGETS.map(describeTarget), null, 2) : renderTargets()); return 0; }
  const commands = { inspect: runInspect, convert: runConvert, diff: runDiff, validate: runValidate };
  if (!Object.hasOwn(commands, command)) throw new Error(`Unknown command: ${command}. Run "skillbridge --help".`);
  if (!input || rest.length) throw new Error(`"${command}" takes exactly one source`);
  return commands[command](input, values);
}

function selectedTargets(values, fallback) {
  const names = [values.targets, values.target].filter(Boolean).join(',').split(',').map(t => t.trim()).filter(Boolean);
  if (names.includes('all')) return TARGETS;
  if (values.universal) names.unshift('universal');
  return names.length ? names : fallback;
}

async function runInspect(input, values) {
  const report = await inspect(input, { source: values.source, targets: selectedTargets(values, TARGETS), skills: values.skill });
  console.log(values.json ? JSON.stringify(report, null, 2) : renderReport(report, { overview: true }));
  return report.failures.length ? 1 : 0;
}

async function runConvert(input, values) {
  const result = await convert(input, { source: values.source, targets: selectedTargets(values, ['universal']), skills: values.skill });
  const { report } = result;
  console.log(values.json ? JSON.stringify(report, null, 2) : renderReport(report));
  if (values.strict && (report.summary.review || report.summary.failed)) {
    console.error('skillbridge: nothing was written, because --strict is set and the points above need review');
    return 1;
  }
  if (!values['dry-run'] && result.outputs.length) console.error('Wrote ' + printable(await writeExport(result, values.output, { sourcePath: input })));
  return report.failures.length ? 1 : 0;
}

async function runDiff(input, values) {
  const targets = selectedTargets(values, []);
  if (targets.length !== 1) throw new Error('"diff" needs exactly one --target');
  const { report, outputs } = await convert(input, { source: values.source, targets, skills: values.skill });
  outputs.forEach(({ name, target, files, original }) => {
    const skill = files.find(f => f.path === 'SKILL.md');
    const text = unifiedDiff(original, skill.data.toString('utf8'), `${name}/SKILL.md`, `${target}/${name}/SKILL.md`);
    process.stdout.write(printable(text || `${name}: SKILL.md is unchanged for ${target}\n`, { multiline: true }));
    for (const file of files) if (file.origin === 'generated') process.stdout.write(printable(unifiedDiff('', file.data.toString('utf8'), '/dev/null', `${target}/${name}/${file.path}`), { multiline: true }));
  });
  for (const failure of report.failures) console.error(printable(`${failure.path}: ${failure.error}`));
  return report.failures.length ? 1 : 0;
}

async function runValidate(input, values) {
  const results = await validate(input);
  const invalid = results.filter(r => r.problems.length);
  if (values.json) console.log(JSON.stringify(results, null, 2));
  else {
    for (const { path, problems } of invalid) console.log(printable(path) + '\n' + problems.map(p => '  - ' + printable(p)).join('\n'));
    console.log(`${results.length - invalid.length} of ${results.length} skill(s) follow the Agent Skills specification`);
  }
  return invalid.length ? 1 : 0;
}

function describeTarget(id) {
  const { label, docs, checked, skillDirs } = PLATFORMS[id];
  return { id, label, skillDirs, docs, checked };
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
  console.error('skillbridge: ' + printable(error.message, { multiline: true }));
  process.exitCode = 1;
});
