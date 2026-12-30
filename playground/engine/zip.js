// Writes a ZIP file, and refuses names that could end up outside its folder.
import { unsafePath } from '../compiler/analysis/security.js';
import { isValidName } from '../compiler/format.js';
import { TARGETS } from '../compiler/platforms/index.js';
import { LIMITS, megabytes, Problem } from './limits.js';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
export function crc32(data) {
  let crc = -1;
  for (const byte of data) crc = TABLE[(crc ^ byte) & 255] ^ crc >>> 8;
  return (crc ^ -1) >>> 0;
}

async function deflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// These hide something or turn text around, so that a name can look like another one.
// Joiners belong to some scripts and to emoji, but not between plain letters.
const UNSEEN = /[\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]|[ -~][\u200c\u200d]|[\u200c\u200d][ -~]/;

/**
 * The files of an export, with the folders that the command line writes. Every
 * part is checked again, although the compiler has done so: this is where a
 * name from a repository becomes a name on somebody's disk.
 */
export function exportFiles(outputs, report, limits = LIMITS) {
  const refuse = (what, value, why) => { throw new Problem('unsafe', `Refused to put ${what} ${JSON.stringify(value)} into the ZIP: ${why}.`); };
  const files = [], taken = new Set();
  let bytes = 0;
  const add = (path, data, executable) => {
    const key = path.normalize('NFC').toLowerCase();
    if (taken.has(key)) refuse('the path', path, 'it occurs twice');
    taken.add(key);
    if (files.length >= limits.outputFiles || (bytes += data.length) > limits.outputBytes) throw new Problem('output', `The result has more than ${limits.outputFiles.toLocaleString('en')} files or ${megabytes(limits.outputBytes)}.`);
    files.push({ path, data, executable: executable === true });
  };
  for (const { target, name, files: content } of outputs) {
    if (!TARGETS.includes(target)) refuse('the target', target, 'it is not known');
    if (!isValidName(name)) refuse('the skill', name, 'it is not a valid name');
    if (unsafePath(name)) refuse('the skill', name, unsafePath(name));
    for (const { path, data, executable } of content) {
      if (typeof path !== 'string' || !path) refuse('the path', path, 'it is not a name');
      if (unsafePath(path)) refuse('the path', path, unsafePath(path));
      if (UNSEEN.test(path)) refuse('the path', path, 'it contains a sign that cannot be seen');
      add(`${target}/${name}/${path}`, data, executable);
    }
  }
  if (!files.length) throw new Problem('output', 'There is nothing to download.');
  if (report) add('conversion-report.json', new TextEncoder().encode(JSON.stringify(report, null, 2) + '\n'), false);
  return files;
}

/** @param {{ path: string, data: Uint8Array, executable: boolean }[]} files @returns {Promise<Uint8Array>} */
export async function zip(files) {
  const parts = [], directory = [], encoder = new TextEncoder();
  let offset = 0;
  for (const { path, data, executable } of files) {
    const name = encoder.encode(path), packed = await deflate(data), small = packed.length < data.length, body = small ? packed : data;
    // Version, UTF-8 names, method, 1 January 1980, checksum, sizes, length of the name.
    const shared = new DataView(new ArrayBuffer(26));
    [20, 0x0800, small ? 8 : 0, 0, 0x21].forEach((value, i) => shared.setUint16(i * 2, value, true));
    [crc32(data), body.length, data.length].forEach((value, i) => shared.setUint32(10 + i * 4, value, true));
    shared.setUint16(22, name.length, true);
    const common = new Uint8Array(shared.buffer), local = new Uint8Array(30 + name.length), central = new Uint8Array(46 + name.length), view = new DataView(central.buffer);
    local.set([0x50, 0x4b, 3, 4]);
    local.set(common, 4);
    local.set(name, 30);
    central.set([0x50, 0x4b, 1, 2, 20, 3]); // Made on a system with Unix permissions.
    central.set(common, 6);
    view.setUint32(38, ((0o100000 | (executable ? 0o755 : 0o644)) << 16) >>> 0, true);
    view.setUint32(42, offset, true);
    central.set(name, 46);
    parts.push(local, body);
    directory.push(central);
    offset += local.length + body.length;
  }
  const size = directory.reduce((sum, d) => sum + d.length, 0), end = new Uint8Array(22), view = new DataView(end.buffer);
  end.set([0x50, 0x4b, 5, 6]);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...parts, ...directory, end]).arrayBuffer());
}
