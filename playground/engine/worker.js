// The compiler runs here, apart from the page, so that the page stays usable and
// can end it at any time. It gets repositories, and never runs anything in them.
import '../compiler/browser/buffer.js';
import { convert } from '../compiler/compile.js';
import { unifiedDiff } from '../compiler/diff.js';
import { sortEntries } from '../compiler/sources/local.js';
import { parseGitHubSource } from '../compiler/sources/github.js';
import example from './example.js';
import { openRepository } from './github.js';
import { LIMITS, Problem } from './limits.js';
import { exportFiles, zip } from './zip.js';

let tree = null, result = null;

/** The example that comes with the page, as if it were a local folder. */
function openExample() {
  const files = new Map(example.map(f => [f.path, Buffer.from(f.text)]));
  return {
    provenance: { type: 'local' }, root: '', hostPath: '/release-kit', skipped: [],
    entries: sortEntries(new Map(example.map(f => [f.path, { path: f.path, type: 'file', bytes: files.get(f.path).length, executable: f.executable }]))),
    read: async path => files.get(path), async close() {}
  };
}

async function convertFor(targets) {
  try { result = await convert('', { targets, git: { tree } }); } catch (error) {
    if (/more than once/.test(error.message)) throw new Problem('duplicates', error.message);
    throw error;
  }
  if (tree.failure) throw tree.failure;
  // The same check as for the download, so that the page never offers one that fails.
  let refusal = null;
  if (result.outputs.length) try { exportFiles(result.outputs, result.report); } catch (error) { refusal = { code: error.code, message: error.message }; }
  return { report: result.report, refusal };
}

/** The page says for which agents it wants something, so that it never gets the answer to another choice. */
async function resultFor(targets) {
  if (result?.report.targets.join() !== targets.join()) await convertFor(targets);
  return result;
}

const tasks = {
  async open({ source, targets }, onProgress) {
    if (source === null) tree = openExample();
    else {
      let parsed;
      try { parsed = parseGitHubSource(source); } catch (error) { throw new Problem('input', error.message); }
      if (!parsed) throw new Problem('input', 'This is not a GitHub repository.');
      tree = await openRepository(parsed, { onProgress });
    }
    onProgress({ stage: 'converting' });
    return convertFor(targets);
  },
  convert: ({ targets }) => convertFor(targets),

  /** What differs between a skill and one version of it, as rows that the page can show. */
  async compare({ targets, skill, target, whole }) {
    const result = await resultFor(targets), output = result.outputs.find(o => o.name === skill && o.target === target), described = result.report.skills.find(s => s.name === skill);
    const dir = described.path === '.' ? '' : described.path + '/', files = [];
    for (const { path, data, origin } of output.files) {
      if (origin === 'copied') { files.push({ path, origin, bytes: data.length }); continue; }
      const before = origin === 'generated' ? '' : path === 'SKILL.md' ? output.original : (await tree.read(dir + path)).toString('utf8');
      files.push({ path, origin, bytes: data.length, ...rows(unifiedDiff(before, data.toString('utf8'), 'a', 'b', whole ? Infinity : 3)) });
    }
    return files;
  },
  async zip({ targets, skill, target }) {
    const result = await resultFor(targets), outputs = result.outputs.filter(o => (!skill || o.name === skill) && (!target || o.target === target));
    return (await zip(exportFiles(outputs, skill ? null : result.report))).buffer;
  }
};

/** A unified diff with line numbers for both sides, and with limits, because lines and files can have any length. */
function rows(diff) {
  const list = [];
  let before = 0, after = 0, left = 0;
  for (const line of diff.split('\n').slice(2, -1)) {
    const hunk = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(line);
    if (hunk && left <= 0) { before = Number(hunk[1]) || 1; after = Number(hunk[3]) || 1; left = Number(hunk[2]) + Number(hunk[4]); list.push({ sign: '@', before, after }); continue; }
    const sign = line[0], text = line.length > LIMITS.rowLength ? `${line.slice(1, LIMITS.rowLength)}… (${line.length.toLocaleString('en')} characters)` : line.slice(1);
    left -= sign === ' ' ? 2 : 1;
    list.push({ sign, text, before: sign === '+' ? null : before++, after: sign === '-' ? null : after++ });
  }
  let shown = 0;
  for (let characters = 0; shown < Math.min(list.length, LIMITS.rows) && characters <= LIMITS.shownCharacters; shown++) characters += list[shown].text?.length ?? 0;
  return { rows: list.slice(0, shown), hidden: list.length - shown };
}

// One after the other: a task must not see the half-finished work of another.
let last = Promise.resolve();
onmessage = ({ data }) => { last = last.then(() => perform(data)); };
async function perform({ id, task, input }) {
  try {
    const value = await tasks[task](input, progress => postMessage({ id, progress }));
    postMessage({ id, value }, value instanceof ArrayBuffer ? [value] : []);
  } catch (error) {
    postMessage({ id, problem: { code: error instanceof Problem ? error.code : 'compiler', message: String(error?.message ?? error), data: error?.data ?? {} } });
  }
}
postMessage({ ready: true });
