// The files that Clavia's sound manager and the USB port of the Nord Stage 3 generation use: one sound in a file, many in a zip.
// "CBIN", a number, the kind in four letters, bank, place, category, version, the CRC-32 of the rest, then the sound as a row of
// bits. Each block of the sound: its length in bytes, its values from the highest bit on, spare bits, filled up to a byte.
// The tables of the values are in the data file of each unit. Evidence: docs/devices/clavia-nordstage3.md.
import { isZip, readZip } from '../../core/disk/zip.js';
import { BlobSource } from '../../core/disk/source.js';

export const HEAD = 44, BODY = 48;
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
export const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
export const put32 = (b, at, v) => { for (let i = 0; i < 4; i++) b[at + i] = Math.floor(v / 2 ** (8 * i)) & 255; };
export const base = (name) => String(name ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');

/** A value of n bits (up to 32) at a bit of the file. */
export function getBits(d, at, n) { let v = 0; for (let i = 0; i < n;) { const p = at + i, take = Math.min(n - i, 8 - (p & 7)); v = v * 2 ** take + ((d[p >> 3] >> (8 - (p & 7) - take)) & ((1 << take) - 1)); i += take; } return v; }
export function setBits(d, at, n, v) { for (let i = n; i > 0;) { const p = at + i, take = Math.min(i, ((p - 1) & 7) + 1), sh = (8 - (p & 7)) & 7, mask = ((1 << take) - 1) << sh; d[(p - 1) >> 3] = (d[(p - 1) >> 3] & ~mask) | (((v % 2 ** take) << sh) & mask); v = Math.floor(v / 2 ** take); i -= take; } }

/** "name:bits,lowest,highest,start[,controller][m][s]": m = three morph amounts follow, one bit wider; s = a signed value, stored as it is
 * (two's complement) instead of counted from the lowest one. A controller from 256 on is an NRPN number.
 * An amount goes up and down as far as the highest value: the unit makes 0 of more. */
const parse = (t) => t.trim().split(/\s+/).map((x) => { const [key, rest] = x.split(':'), m = rest.includes('m'), sg = rest.includes('s'), [bits, lo, hi, start, cc] = rest.replace(/[ms]/g, '').split(',').map(Number); return { key, bits, lo, hi, start, cc: cc ?? null, m, sg }; });

/** blocks: [[name, values, spare bits]], order: [[name, suffix for the keys]]. */
export function layoutOf(blocks, order) {
  const F = {}, starts = [], B = Object.fromEntries(blocks.map(([n, t, pad]) => [n, { list: parse(t), pad }])); let at = BODY * 8;
  for (const [name, suffix] of order) {
    const b = B[name], from = at; at += 8;
    for (const x of b.list) {
      const f = F[x.key + suffix] = { ...x, key: x.key + suffix, plain: x.key, suffix, at, morph: [] }; at += x.bits;
      if (x.m) for (let i = 0; i < 3; i++) { f.morph.push({ at, bits: x.bits + 1, off: x.hi - x.lo, top: x.hi }); at += x.bits + 1; }
    }
    at += b.pad; at += (8 - (at & 7)) & 7;
    starts.push({ at: from, bytes: (at - from) / 8 - 1, suffix, name });
  }
  return { F, blocks: starts, size: at / 8 };
}

/** Reads and writes the values of one kind of file. A kind of three letters has a 0 as its fourth. also: other version numbers with the same form. */
export function kindOf({ kind, version, also = [], layout }) {
  const { F, blocks, size } = layout, ending = kind.replace(/\0/g, ''), known = [version, ...also];
  const read = (d, k) => { const f = F[k], v = getBits(d, f.at, f.bits); return f.sg ? (v >= 2 ** (f.bits - 1) ? v - 2 ** f.bits : v) : v + f.lo; };
  const write = (d, k, v) => { const f = F[k]; setBits(d, f.at, f.bits, Math.max(f.lo, Math.min(f.hi, v)) - (f.sg ? 0 : f.lo)); };
  const morph = (d, k, n) => { const m = F[k].morph[n]; return getBits(d, m.at, m.bits) - m.off; };
  const setMorph = (d, k, n, v) => { const m = F[k].morph[n]; setBits(d, m.at, m.bits, Math.max(-m.top, Math.min(m.top, v)) + m.off); };
  /** The values at their start, without a sound's name. */
  const blank = (extra = 0) => {
    const d = new Uint8Array(size + extra); d.set([...'CBIN'].map((c) => c.charCodeAt(0))); d[4] = 1; d.set([...kind].map((c) => c.charCodeAt(0)), 8);
    d[20] = version & 255; d[21] = version >> 8; d[46] = version >> 8; d[47] = version & 255;
    for (const b of blocks) d[b.at >> 3] = b.bytes;
    for (const [k, f] of Object.entries(F)) { write(d, k, f.start); f.morph.forEach((_, n) => setMorph(d, k, n, 0)); }
    return d;
  };
  /** Why a file is not one that this editor reads, or null. */
  const refuse = (b) => {
    if (b.length < BODY || text(b, 0, 4) !== 'CBIN' || text(b, 8, 4) !== kind) return `It is not a .${ending} file.`;
    if (b.length !== size || !known.includes((b[46] << 8) | b[47]) || blocks.some((x) => b[x.at >> 3] !== x.bytes)) return 'It has the form of another system version. Load it into the unit or its sound manager and save it again.';
    return u32(b, 24) === crc32(b.subarray(HEAD)) ? null : 'The file is damaged: its check sum is wrong.';
  };
  const file = (d) => { const b = d.slice(0, size); put32(b, 24, crc32(b.subarray(HEAD))); return b; };
  return { kind, ending, F, size, blocks, read, write, morph, setMorph, blank, refuse, file };
}

/** The sounds of chosen files, also in a zip or a bundle of the sound manager: [{ name, bytes() }]. Only what is opened is read. */
export async function soundsOf(f, kinds) {
  const src = new BlobSource(f), own = (n) => kinds.find((k) => n.toLowerCase().endsWith(`.${k}`)) ?? null;
  if (!isZip(await src.read(0, Math.min(4, src.size)))) return [{ name: base(f.name), kind: own(f.name), path: f.name, bytes: () => src.read(0, src.size) }];
  const zip = await readZip(src);
  return zip.entries.filter((e) => !e.dir && own(e.name)).map((e) => ({ name: base(e.name), kind: own(e.name), path: e.name, bytes: () => zip.read(e) }));
}
