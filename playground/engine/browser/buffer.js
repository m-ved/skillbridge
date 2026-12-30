// The part of Buffer that the compiler uses, on top of what every browser has.
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const utf8 = name => { if (!/^utf-?8$/i.test(name)) throw new Error('Only UTF-8 is supported, not ' + name); };

export class Buffer extends Uint8Array {
  static from(value, encoding = 'utf8') {
    if (typeof value === 'string') { utf8(encoding); value = encoder.encode(value); }
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value, copy = new Buffer(bytes.length);
    copy.set(bytes);
    return copy;
  }
  static concat(list) {
    const all = new Buffer(list.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of list) { all.set(part, at); at += part.length; }
    return all;
  }
  static byteLength(text) { return encoder.encode(text).length; }
  static isBuffer(value) { return value instanceof Buffer; }
  equals(other) { return this.length === other.length && this.every((byte, i) => byte === other[i]); }
  toString(encoding = 'utf8', start = 0, end = this.length) { utf8(encoding); return decoder.decode(this.subarray(start, end)); }
}
globalThis.Buffer ??= Buffer;
