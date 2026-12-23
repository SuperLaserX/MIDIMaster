// The dump format of the ColdFire Nords (Stage Classic, Stage EX): F0 33 id model type a b c, packed bytes, sum, F7.
// Packed: groups of up to seven bytes, first their lowest bits (bit k: byte k), then each byte halved. The sum covers
// everything after F0 too, F0 included. The bytes hold bit fields one after another, highest bit first.
export const HEAD = 8;

export const unpack = (s) => {
  const o = [];
  for (let i = 0; i < s.length; i += 8) for (let k = 1; k < 8 && i + k < s.length; k++) o.push((s[i + k] << 1) | ((s[i] >> (k - 1)) & 1));
  return Uint8Array.from(o);
};
export function pack(u) {
  const o = [];
  for (let i = 0; i < u.length; i += 7) {
    const g = Array.from(u.slice(i, i + 7));
    o.push(g.reduce((m, x, k) => m | ((x & 1) << k), 0), ...g.map((x) => x >> 1));
  }
  return o;
}
/** Bytes of a message that carries n data bytes. */
export const messageLength = (n) => HEAD + n + Math.ceil(n / 7) + 2;
const sum = (m) => m.reduce((a, x) => (a + x) & 127, 0);
/** head: the eight bytes from F0 on. */
export const frame = (head, u) => { const m = [...head, ...pack(u)]; return [...m, sum(m), 0xf7]; };
export const sumOk = (m) => m[m.length - 1] === 0xf7 && sum(Array.from(m).slice(0, -2)) === m[m.length - 2];
export const payload = (m) => unpack(m.slice(HEAD, m.length - 2));

/** Bit field {at, bits, signed} of the unpacked bytes. */
export function getBits(d, f) {
  let v = 0;
  for (let i = f.at; i < f.at + f.bits; i++) v = v * 2 + ((d[i >> 3] >> (7 - (i & 7))) & 1);
  return f.signed && v >= 2 ** (f.bits - 1) ? v - 2 ** f.bits : v;
}
export function setBits(d, f, v) {
  for (let i = f.at + f.bits - 1; i >= f.at; i--, v >>= 1) { const m = 128 >> (i & 7); if (v & 1) d[i >> 3] |= m; else d[i >> 3] &= ~m; }
}

/** The names' letters: 6 bits each. */
export const CHARS = ` ${'abcdefghijklmnopqrstuvwxyz'}${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'}0123456789-`;
const NAME = Array.from({ length: 16 }, (_, i) => ({ at: 8 + 6 * i, bits: 6 }));
export const nameOf = (d) => NAME.map((f) => CHARS[getBits(d, f)] ?? ' ').join('').trimEnd();
export function withName(d, text) {
  const o = Uint8Array.from(d), t = String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/_/g, '-').padEnd(16);
  NAME.forEach((f, i) => setBits(o, f, Math.max(0, CHARS.indexOf(t[i]))));
  return o;
}
/** Reads an OS table ("group:number,bits,max,default[,m]" ...) into fields from bit `at` on; `morph`: the three amounts before a value. */
export function readTable(text, at) {
  const list = text.trim().split(/ +/).map((t) => {
    const [id, bits, max, def, m] = t.split(',');
    const n = Number(bits), morph = m ? [0, 1, 2].map(() => { const f = { at, bits: n + 1, signed: true }; at += n + 1; return f; }) : null;
    const f = { id, at, bits: n, max: Number(max), def: Number(def), morph };
    at += n;
    return f;
  });
  return { list, byId: Object.fromEntries(list.map((f) => [f.id, f])), end: at };
}
