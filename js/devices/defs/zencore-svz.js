// Roland SVZ sound files of ZEN-Core tones, read and written. Two kinds hold tones: the files for instruments (.svz)
// and the software synthesizer's own banks (.bin, compressed). Layout and checks: docs/devices/roland-mv1.md, "SVZ files".
//
//   readSvz(bytes) (async) -> { kind: 'tones', source: 'instrument' | 'software', tones: [{ slot, record, model, area }], kits: [names] }
//                           | { kind: 'samples' } | null (not such a file). Throws when the file is damaged.
//       record: the 1,632 bytes of zencore-record.js; model: number of its sound model (0: none); area: the model's part
//   writeSvz([{ record, area }]) -> the .svz bytes, as the software exports them for hardware

import { RECORD_SIZE } from './zencore-record.js';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

const FULL = 2048; // a tone with its model part
const AREA = FULL - RECORD_SIZE;
const text = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
export const isSvz = (b) => b?.length > 32 && text(b, 0, 4) === 'SVZa';
const u32 = (b, o) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(o, true);

/** The sections of a file: { tag, format, data }. */
function sections(b) {
  const first = u32(b, 24);
  if (first < 32 || first > b.length || first % 16) throw new Error('The file is damaged (its table of contents).');
  const out = [];
  for (let o = 16; o < first; o += 16) {
    const at = u32(b, o + 8); const len = u32(b, o + 12);
    if (at + len > b.length) throw new Error('The file is cut short.');
    out.push({ tag: text(b, o, 4), format: text(b, o + 4, 4), data: b.subarray(at, at + len) });
  }
  return out;
}
/** The records of a section, each checked. */
function records({ tag, data }) {
  const [count, size, at] = [0, 4, 8].map((o) => u32(data, o));
  if (at !== 16 + 4 * count || at + count * size > data.length) throw new Error(`The file is damaged (${tag}).`);
  return Array.from({ length: count }, (_, i) => {
    const r = data.subarray(at + i * size, at + (i + 1) * size);
    if (crc32(r) !== u32(data, 16 + 4 * i)) throw new Error(`The file is damaged (${tag} ${i + 1}: wrong checksum).`);
    return r;
  });
}
async function inflate(b) {
  try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); } catch { throw new Error('The file is damaged (compressed data).'); }
}
const toneOf = (full, slot) => {
  const area = full.slice(RECORD_SIZE, FULL - 3); // the last bytes are the file's own marks
  return { slot, record: full.slice(0, RECORD_SIZE), model: area[0] + area[1] * 256, area };
};
const nameAt = (r) => text(r, 0, 16).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

export async function readSvz(bytes) {
  const b = Uint8Array.from(bytes);
  if (!isSvz(b)) return null;
  const list = sections(b);
  const find = (tag) => list.find((s) => s.tag === tag && s.format === 'ZCOR');
  if (list.some((s) => /^USPa|^USDa/.test(s.tag))) return { kind: 'samples' };
  const packed = find('EXTa');
  if (packed) {
    const at = 64; // section header, a header with the size, then the zlib stream
    const raw = await inflate(packed.data.subarray(at));
    if (raw.length !== u32(packed.data, 40)) throw new Error('The file is damaged (compressed data).');
    const [head, size, count] = [4, 8, 12].map((o) => u32(raw, o));
    if (text(raw, 0, 4) !== 'SVDx' || size < 16 + FULL || head + size * count > raw.length) throw new Error('This bank has a layout that is not known yet.');
    const tones = Array.from({ length: count }, (_, i) => toneOf(raw.subarray(head + i * size + 16, head + i * size + 16 + FULL), i))
      .filter((t) => nameAt(t.record) !== 'INITIAL TONE');
    return { kind: 'tones', source: 'software', tones, kits: [] };
  }
  const full = find('MDLa'); const plain = find('PATa'); const kits = find('RHYa');
  if (!full && !plain && !kits) throw new Error('No tones in this file.');
  const src = full ? records(full) : plain ? records(plain) : [];
  if (src.some((r) => r.length !== (full ? FULL : RECORD_SIZE))) throw new Error('This file has a layout that is not known yet.');
  const tones = src.map((r, i) => (full ? toneOf(r, i) : { slot: i, record: r.slice(), model: 0, area: new Uint8Array(AREA - 3) }));
  return { kind: 'tones', source: 'instrument', tones, kits: kits ? records(kits).map(nameAt) : [] };
}

// the format's own signature block, the same in every file exported for hardware by one version
const SIGNATURE = [0x02, 0, 0x70, 0x86, 0x3e, 0xc2, 0x38, 0xc2, 0x03, 0x80, 0x10, 0x80, 0x10, 0x80, 0x10, 0x80, ...new Array(16).fill(0)];
const le = (...v) => { const o = new Uint8Array(4 * v.length); const d = new DataView(o.buffer); v.forEach((x, i) => d.setUint32(4 * i, x, true)); return o; };
const join = (list) => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { o.set(x, at); at += x.length; } return o; };
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function writeSvz(tones) {
  if (!tones.length) throw new Error('No tones to write.');
  const section = (list) => join([le(list.length, list[0].length, 16 + 4 * list.length, 0), le(...list.map((r) => crc32(r))), ...list]);
  const parts = [
    ['DIFa', section([Uint8Array.from(SIGNATURE)])],
    ['PATa', section(tones.map((t) => t.record))],
    ['MDLa', section(tones.map((t) => { const r = new Uint8Array(FULL); r.set(t.record); if (t.area) r.set(t.area.subarray(0, AREA - 3), RECORD_SIZE); r[FULL - 3] = r[FULL - 2] = 1; return r; }))],
  ];
  let at = 16 + 16 * parts.length;
  const table = parts.map(([tag, d]) => { const e = join([ascii(`${tag}ZCOR`), le(at, d.length)]); at += d.length; return e; });
  return join([ascii('SVZa'), Uint8Array.of(3, 3), ascii('RC001'), Uint8Array.of(1, 0, 0, 0, 0), ...table, ...parts.map(([, d]) => d)]);
}
