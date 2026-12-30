// SHA-256 for the compiler, which needs the result at once. The version of the
// browser answers later. test/playground.test.js compares it with Node.js.
const K = new Uint32Array(64), START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
for (let candidate = 2, found = 0; found < 64; candidate++) {
  let prime = true;
  for (let i = 2; i * i <= candidate; i++) if (candidate % i === 0) { prime = false; break; }
  if (prime) K[found++] = (Math.cbrt(candidate) % 1) * 2 ** 32;
}
const turn = (x, n) => x >>> n | x << 32 - n;

export function sha256(data) {
  const length = ((data.length + 8 >> 6) + 1) * 64, padded = new Uint8Array(length), view = new DataView(padded.buffer);
  padded.set(data);
  padded[data.length] = 0x80;
  view.setUint32(length - 8, Math.floor(data.length / 2 ** 29));
  view.setUint32(length - 4, data.length << 3 >>> 0);
  const hash = new Uint32Array(START), w = new Uint32Array(64);
  for (let block = 0; block < length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) w[i] = w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10);
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      const one = h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, d + one | 0, c, b, a, one + two | 0];
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => { hash[i] += value; });
  }
  return [...hash].map(x => x.toString(16).padStart(8, '0')).join('');
}

export default {
  createHash(name) {
    if (name !== 'sha256') throw new Error('Unknown hash: ' + name);
    const parts = [];
    return { update(data) { parts.push(Buffer.from(data)); return this; }, digest: () => sha256(parts.length === 1 ? parts[0] : Buffer.concat(parts)) };
  }
};
