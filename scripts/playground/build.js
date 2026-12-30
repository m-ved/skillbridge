// Builds the playground: the page as it is, and the compiler with other imports.
//
//   npm run playground         build it and show it on http://127.0.0.1:4173
//   npm run playground:build   only build it, into playground/dist
//
// The compiler is copied and not rewritten. The only thing that may differ is
// where an import points: to a browser version of a Node.js module, or to the
// reader that gets a repository over HTTP. The build stops at anything else.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const DIST = path.join(ROOT, 'playground/dist');
const EXAMPLE = 'examples/claude-code/release-kit';

/** Import -> file below compiler/. Whatever is missing here stops the build. */
const BROWSER = Object.freeze({
  'node:buffer': 'browser/buffer.js', 'node:child_process': 'browser/none.js', 'node:crypto': 'browser/crypto.js', 'node:fs': 'browser/fs.js',
  'node:fs/promises': 'browser/fs.js', 'node:os': 'browser/none.js', 'node:path': 'browser/path.js', 'node:util': 'browser/none.js', yaml: 'yaml/index.js'
});
const REPLACED = new Set(['sources/index.js']), UNUSED = new Set(['cli.js']);
// Exactly the forms that the compiler uses. A looser pattern would also match pieces of other code.
const NAMES = String.raw`\{ [\w$]+(?: as [\w$]+)?(?:, [\w$]+(?: as [\w$]+)?)* \}`;
const IMPORT = new RegExp(`^((?:import (?:[\\w$]+|${NAMES}|[\\w$]+, ${NAMES}|\\* as [\\w$]+)|export ${NAMES}) from |import )'([^'\\\\]+)';$`);

/** Where an import has to point instead, seen from a file of the compiler. */
function replacement(name, file) {
  if (!Object.hasOwn(BROWSER, name)) throw new Error(`${file} imports ${name}, for which there is no browser version`);
  return ('../'.repeat(file.split('/').length - 1) || './') + BROWSER[name];
}
/**
 * The number of lines at the start of a file that hold nothing but comments and
 * imports. Only there is a line surely an import, and not part of a longer text.
 */
function head(lines) {
  let i = 0;
  while (i < lines.length && (!lines[i].trim() || lines[i].startsWith('//') || (IMPORT.test(lines[i]) && lines[i].startsWith('import ')))) i++;
  return i;
}

/** One compiler file with its imports redirected, line by line. */
export function redirect(text, file) {
  const lines = text.split('\n'), end = head(lines);
  return lines.map((line, i) => {
    const match = i < end && line.match(IMPORT);
    return match && !match[2].startsWith('.') ? `${match[1]}'${replacement(match[2], file)}';` : line;
  }).join('\n');
}

/** Stop unless every difference is an import at the start that points exactly where it should. */
export function assertSameCode(before, after, file) {
  // Other signs end a line as well, and would make code of what looks like a comment here.
  if (/[\r\u2028\u2029]/.test(before)) throw new Error(`${file} has unusual line endings`);
  const a = before.split('\n'), b = after.split('\n'), end = head(a);
  const allowed = (line, i) => { const match = i < end && line.match(IMPORT); return match && !match[2].startsWith('.') ? `${match[1]}'${replacement(match[2], file)}';` : line; };
  if (a.length !== b.length || a.some((line, i) => b[i] !== allowed(line, i))) throw new Error(`The build would change more than imports in ${file}`);
  if (b.slice(end).some(line => IMPORT.test(line) && !line.match(IMPORT)[2].startsWith('.')) || b.some(line => !/^\s*(?:\/\*|\*|\/\/)/.test(line) && /\bimport\(|\brequire\(/.test(line))) throw new Error(`${file} imports something outside its first lines`);
}

const list = async dir => (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/')).sort();

/** The built-in example as data, so that the first visit needs no network. */
async function exampleSource() {
  const dir = path.join(ROOT, EXAMPLE), files = [];
  for (const file of await list(dir)) {
    const data = await fs.readFile(path.join(dir, file));
    // Windows has no executable bit, and the page must not depend on who built it.
    files.push({ path: file, executable: file.endsWith('.sh'), text: data.toString('utf8').replaceAll('\r\n', '\n') });
  }
  return `// Built from ${EXAMPLE}\nexport default ${JSON.stringify(files)};\n`;
}

/**
 * @param {string} out the folder to make
 * @param {string} [github] where to ask instead of GitHub. Only for tests in browsers that cannot be given other answers.
 */
export async function build(out = DIST, github) {
  await fs.rm(out, { recursive: true, force: true });
  const compiler = path.join(out, 'compiler'), src = path.join(ROOT, 'src');
  for (const file of await list(src)) {
    if (REPLACED.has(file) || UNUSED.has(file)) continue;
    // Git can check files out with the line endings of Windows.
    const before = (await fs.readFile(path.join(src, file), 'utf8')).replaceAll('\r\n', '\n'), after = redirect(before, file);
    assertSameCode(before, after, file);
    await fs.mkdir(path.dirname(path.join(compiler, file)), { recursive: true });
    await fs.writeFile(path.join(compiler, file), after);
  }
  const page = path.join(ROOT, 'playground'), { version } = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  await fs.cp(path.join(page, 'engine/browser'), path.join(compiler, 'browser'), { recursive: true });
  await fs.writeFile(path.join(compiler, 'browser/package.js'), `export default ${JSON.stringify(JSON.stringify({ version }))};\n`);
  await fs.copyFile(path.join(page, 'engine/source.js'), path.join(compiler, 'sources/index.js'));
  // The browser version that comes with the locked dependency.
  await fs.cp(path.join(ROOT, 'node_modules/yaml/browser'), path.join(compiler, 'yaml'), { recursive: true, filter: f => !f.endsWith('package.json') });
  await fs.copyFile(path.join(ROOT, 'node_modules/yaml/LICENSE'), path.join(compiler, 'yaml/LICENSE'));
  await fs.mkdir(path.join(out, 'engine'), { recursive: true });
  for (const file of await list(page)) {
    if (file.startsWith('dist/') || file.startsWith('engine/browser/') || file === 'engine/source.js') continue;
    await fs.mkdir(path.dirname(path.join(out, file)), { recursive: true });
    await fs.copyFile(path.join(page, file), path.join(out, file));
  }
  await fs.writeFile(path.join(out, 'engine/example.js'), await exampleSource());
  if (github) {
    for (const [file, from, to] of [['engine/github.js', "API = 'https://api.github.com', RAW = 'https://raw.githubusercontent.com'", `API = '${github}/api', RAW = '${github}/raw'`], ['index.html', 'connect-src https://api.github.com https://raw.githubusercontent.com;', `connect-src ${github};`]]) {
      const text = await fs.readFile(path.join(out, file), 'utf8');
      if (text.split(from).length !== 2) throw new Error(`Cannot find where ${file} names GitHub`);
      await fs.writeFile(path.join(out, file), text.replace(from, to));
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(await fs.realpath(process.argv[1])).href) {
  await build();
  console.log('Built ' + path.relative(process.cwd(), DIST));
  if (process.argv.includes('--serve')) {
    const { serve } = await import('./serve.js');
    const { url } = await serve(DIST, Number(process.env.PORT ?? 4173));
    console.log(`Playground on ${url}\nIt is reachable from this computer only. Press Ctrl-C to stop it.`);
  }
}
