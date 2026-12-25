// HFE files of the HxC floppy emulator (version 1): the tracks of a floppy disk as the drive's bits, MFM at double or high density,
// read into the sectors of a raw image and written from one. No DOM. Written from the published description of the format.
//
// File: 512 bytes header ("HXCPICFE", 8 revision, 9 tracks, 10 sides, 11 encoding: 0 MFM, 12 kbit/s, 14 turns/min, 16 kind of drive, 18 track
// list / 512, 20 writing allowed, 21 single step). Track list: 4 bytes a track, place / 512 and the bytes of both sides. A track is blocks
// of 256 bytes of side 0 and 256 of side 1; the lowest bit of a byte comes first. Two bits on the disk are one bit of data: clock, data.
// A track: ... 3 x A1 without a clock (4489), FE, track, side, sector, size (128 << n), checksum; 3 x A1, FB, the data, checksum; gaps of 4E.
//
// layout = { name: the unit in "a disk of the ...", tracks, sides, sectors: [[number, bytes]] in the order of the raw image, order: the numbers as they stand on the track,
//   rate: kbit/s, gap: [after the index mark, after each sector], drive }. A raw image has the sides of a track one after the other.

const BLOCK = 512, HALF = 256, SYNC = 0x4489, ENCODINGS = ['MFM', 'Amiga MFM', 'FM', 'Emu FM'];
const CRC = Uint16Array.from({ length: 256 }, (_, i) => { let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1; return c; });
const crc = (b, from, to, c = 0xcdb4) => { for (let i = from; i < to; i++) c = ((c << 8) & 0xffff) ^ CRC[(c >> 8) ^ b[i]]; return c; }; // cdb4: after the three A1
const magic = (b) => String.fromCharCode(...b.subarray(0, 8)), u16 = (b, p) => b[p] | (b[p + 1] << 8);
export const isHfe = (b) => ['HXCPICFE', 'HXCHFEV3'].includes(magic(b));
export const rawSize = (l) => l.tracks * l.sides * l.sectors.reduce((n, [, size]) => n + size, 0);

/** The bytes of one side of a track as the file has them. */
function sideBytes(b, at, length, side) {
  const n = length >> 1, o = new Uint8Array(n); for (let i = 0; i < n; i += HALF) { const p = at + i * 2 + side * HALF; o.set(b.subarray(p, p + Math.min(HALF, n - i)), i); } return o;
}
/** The sectors on one side of a track: [{ track, side, no, size, data, ok }]. data is null where no data follows the sector's head. */
export function sectorsOf(cells) {
  const bits = cells.length * 8, found = []; if (bits < 256) return found; // the track is a ring: a sector may stand over its start
  const bit = (p) => { const q = p % bits; return (cells[q >> 3] >> (q & 7)) & 1; };
  const take = (p, n) => { const o = new Uint8Array(n); for (let i = 0, q = p + 1; i < n; i++) { let v = 0; for (let k = 0; k < 8; k++, q += 2) v = (v << 1) | bit(q); o[i] = v; } return o; };
  let head = null, word = 0;
  for (let p = 0, end = bits + 16; p < end || (head && p < bits * 2); p++) {
    word = ((word << 1) | bit(p)) & 0xffff; if (word !== SYNC || p < 15) continue;
    let q = p + 1; for (;;) { let w = 0; for (let k = 0; k < 16; k++) w = (w << 1) | bit(q + k); if (w !== SYNC) break; q += 16; if (q > bits * 2) return found; }
    const [mark] = take(q, 1);
    if (mark === 0xfe) {
      if (q >= bits + 16) break; const h = take(q, 7); if (head) found.push(head);
      head = crc(h, 0, 7) ? null : { track: h[1], side: h[2], no: h[3], size: 128 << (h[4] & 7), data: null, ok: false, at: q };
    } else if ((mark === 0xfb || mark === 0xf8) && head) {
      if (q - head.at < 16 * 60) { const x = take(q, head.size + 3); head.data = x.slice(1, head.size + 1); head.ok = !crc(x, 0, x.length); } // farther away it belongs to a head that cannot be read
      found.push(head); if (head.ok) q += 16 * (head.size + 2); head = null;
    }
    p = q - 1; word = 0;
  }
  if (head) found.push(head); const at = new Set(); return found.filter((s) => { const k = s.at % bits; if (at.has(k)) return false; at.add(k); return true; });
}

/**
 * An HFE file as a raw image: { bytes, bad: [{ track, side, no, at, size, what }], sides }. bad: the sectors that are not in the file or
 * have a wrong checksum, with their place in the image; they are zeros there, never a guess. Throws when it is no HFE file it can read, or a disk of another unit.
 */
export function fromHfe(b, layout) {
  const m = magic(b); if (m === 'HXCHFEV3') throw new Error('This is an HFE file of version 3. Save it as HFE version 1 or as a raw image first.');
  if (m !== 'HXCPICFE' || b.length < 2 * BLOCK) throw new Error('This is not an HFE file.');
  if (b[8]) throw new Error(`This HFE file has revision ${b[8]}. This page reads revision 0.`);
  if (b[11]) throw new Error(`This HFE file has a disk in ${ENCODINGS[b[11]] ?? 'an unknown format'}. This page reads MFM.`);
  const out = new Uint8Array(rawSize(layout)), bad = [], list = u16(b, 18) * BLOCK; let at = 0;
  for (let track = 0; track < layout.tracks; track++) for (let side = 0; side < layout.sides; side++) {
    const place = u16(b, list + 4 * track) * BLOCK, length = u16(b, list + 4 * track + 2), there = track < b[9] && side < b[10] && place && place < b.length;
    const found = there ? sectorsOf(sideBytes(b, place, length, side)).filter((s) => s.track === track) : [];
    for (const [no, size] of layout.sectors) {
      const all = found.filter((s) => s.no === no), good = all.filter((s) => s.ok && s.size === size), [s] = good;
      const what = !s ? (all.length ? (all.some((x) => x.data && x.size === size) ? 'wrong checksum' : all.some((x) => x.size !== size) ? 'other size' : 'no data') : 'missing') : good.some((x) => x.data.some((v, i) => v !== s.data[i])) ? 'two with different contents' : null;
      if (what) bad.push({ track, side, no, at, size, what }); else out.set(s.data, at); at += size;
    }
  }
  const sides = layout.tracks * layout.sides, all = sides * layout.sectors.length; // most of it, or one sector of every track: a disk of something else
  if (bad.length > all / 2 || layout.sectors.some(([no]) => bad.filter((x) => x.no === no).length === sides)) throw new Error(`This HFE file does not hold a disk of the ${layout.name}: ${bad.length} of ${all} sectors cannot be read.`);
  return { bytes: out, bad };
}

/** What cannot be read, by track and side: ["Track 12, side 0: sector 3 (wrong checksum)"]. */
export function badText(bad) {
  const by = new Map(); for (const x of bad) { const k = `Track ${x.track}, side ${x.side}`; by.set(k, [...(by.get(k) ?? []), x]); }
  return [...by].map(([k, l]) => `${k}: ${[...new Set(l.map((x) => x.what))].map((w) => { const n = l.filter((x) => x.what === w).map((x) => x.no); return `sector${n.length > 1 ? 's' : ''} ${n.join(', ')} (${w})`; }).join(', ')}`);
}
/** Does one of the sectors that cannot be read touch these bytes of the image? */
export const touches = (bad, from, size) => bad.some((x) => x.at < from + size && x.at + x.size > from);

/** One side of a track as cells, `length` bytes long. */
function writeSide(raw, at, track, side, layout, length) {
  const cells = new Uint8Array(length); let p = 0, last = 0;
  const cell = (v) => { if (v) cells[p >> 3] |= 1 << (p & 7); p++; };
  const byte = (v) => { for (let k = 7; k >= 0; k--) { const d = (v >> k) & 1; cell(!d && !last); cell(d); last = d; } };
  const raw16 = (v) => { for (let k = 15; k >= 0; k--) cell((v >> k) & 1); last = v & 1; }, many = (v, n) => { for (let i = 0; i < n; i++) byte(v); };
  const block = (b) => { many(0, 12); for (let i = 0; i < 3; i++) raw16(SYNC); const c = crc(b, 0, b.length); b.forEach(byte); byte(c >> 8); byte(c & 255); };
  const places = new Map(); let q = at; for (const [no, size] of layout.sectors) { places.set(no, [q, size]); q += size; }
  many(0x4e, layout.gap[0]);
  for (const no of layout.order) {
    const [from, size] = places.get(no), data = new Uint8Array(size + 1); data[0] = 0xfb; data.set(raw.subarray(from, from + size), 1);
    block(Uint8Array.of(0xfe, track, side, no, Math.log2(size / 128))); many(0x4e, 22); block(data); many(0x4e, layout.gap[1]);
  }
  if (p > length * 8) throw new Error('The sectors do not fit on a track.'); while (p < length * 8) byte(0x4e); return cells;
}
/** A raw image as an HFE file. */
export function toHfe(raw, layout) {
  if (raw.length !== rawSize(layout)) throw new Error('The image has another size.');
  const { tracks, sides } = layout, length = layout.rate * 50, blocks = Math.ceil(length / HALF), b = new Uint8Array((2 + tracks * blocks) * BLOCK).fill(0xff), v = new DataView(b.buffer), one = raw.length / tracks / sides; // 300 turns a minute: rate x 200 ms, twice
  b.set(new TextEncoder().encode('HXCPICFE')); b.set([0, tracks, sides, 0], 8); v.setUint16(12, layout.rate, true); v.setUint16(14, 0, true); b.set([layout.drive, 1], 16); v.setUint16(18, 1, true);
  for (let t = 0; t < tracks; t++) {
    const at = 2 + t * blocks; v.setUint16(BLOCK + 4 * t, at, true); v.setUint16(BLOCK + 4 * t + 2, length * 2, true);
    for (let s = 0; s < 2; s++) { const cells = s < sides ? writeSide(raw, (t * sides + s) * one, t, s, layout, length) : new Uint8Array(length); for (let i = 0; i < length; i += HALF) b.set(cells.subarray(i, i + HALF), at * BLOCK + i * 2 + s * HALF); }
  }
  return b;
}
