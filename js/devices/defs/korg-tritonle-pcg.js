// Korg TRITON Le: its own PCG files (product 'c', the format korg-microx-pcg.js describes) read and written as they are:
// the Le's data needs no conversion. Chunks PRG1 (PBK1 banks A-D, 444-byte programs), CMB1 (CBK1 A-C, 352-byte
// combinations), DKT1 (DBK1: 16 INT kits, then 8 User; 4112 bytes), ARP1 (ABK1: U000-U199 INT, then U200-U215 User;
// 320 bytes), GLB1 (the global's RAM image, 0x358 bytes). The bank ids follow Korg's microX / X50 Editor's import
// (FUN_10081710: kits 16 per bank, bank 1 or 0x20000.. the User kits; patterns bank 1 or 0x20000.. from U200).
// The 850-byte global dump is the RAM image less 0x348-0x34D (MIDI channel, Local Control, clock, filters, memory
// protect, LCD contrast: RAM only, re/korg/triton/work/notes.txt): on writing, those six bytes are the ones Korg's editor
// writes into a TRITON Le/TR PCG (0, 0, D1, 1F, 0, 14).

import { identifyPcg, PCG_KINDS } from './korg-microx-pcg.js';

const C = 0x63;
const SIZE = { program: 0x1bc, combination: 0x160, drumkit: 0x1010, arppattern: 0x140 };
const COUNT = { program: 512, combination: 384, drumkit: 24, arppattern: 216 };
const GLB = 0x358;
const RAM_ONLY = [0, 0, 0xd1, 0x1f, 0, 0x14];
const SUB = { PRG1: ['PBK1', 'program'], CMB1: ['CBK1', 'combination'], DKT1: ['DBK1', 'drumkit'], ARP1: ['ABK1', 'arppattern'] };

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const putBe32 = (b, o, v) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const putId = (b, o, s) => { for (let i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); };
const nameOf = (d) => String.fromCharCode(...d.subarray(0, 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

/** The first position of a bank's items, or null for a bank the TRITON Le does not have. */
function startOf(object, bank) {
  if (object === 'program') return bank < 4 ? bank * 128 : null;
  if (object === 'combination') return bank < 3 ? bank * 128 : null;
  if (object === 'drumkit') return bank === 0 ? 0 : bank === 1 || bank === 0x20000 ? 16 : null;
  return bank === 0 ? 0 : bank === 1 || bank === 0x20000 ? 200 : null;
}

/** The 850-byte global dump from a PCG's GLB1 (0x358), and back. */
export const globalFromPcg = (g) => { const d = new Uint8Array(850); d.set(g.subarray(0, 0x348)); d.set(g.subarray(0x34e, 0x358), 0x348); return d; };
export function globalToPcg(d) {
  const g = new Uint8Array(GLB);
  g.set(d.subarray(0, 0x348));
  g.set(RAM_ONLY, 0x348);
  g.set(d.subarray(0x348, 0x352), 0x34e);
  return g;
}

/** A TRITON Le PCG: { kind, items: [{ object, data, bank, index, name }], dropped }, or null when it is not one (or is
 *  damaged). items in the definition's layout: programs and combinations by bank and number, the others by index. */
export function readLePcg(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (identifyPcg(b) !== PCG_KINDS[6] || b[4] !== C) return null;
  const items = [];
  const dropped = [];
  let global = null;
  try {
    const total = be32(b, 0x14);
    if (b.length - 0x18 < total) return null;
    let p = 0x18;
    const end = 0x18 + total;
    while (p + 8 <= end) {
      const id = ascii(b, p, 4);
      const size = be32(b, p + 4);
      if (p + 8 + size > end) return null;
      if (SUB[id]) {
        const [want, object] = SUB[id];
        let q = p + 8;
        while (q + 0x14 <= p + 8 + size) {
          const sid = ascii(b, q, 4);
          const ssize = be32(b, q + 4);
          const count = be32(b, q + 8);
          const isize = be32(b, q + 0x0c);
          const bank = be32(b, q + 0x10);
          if (q + 8 + ssize > p + 8 + size || 0x0c + count * isize > ssize) return null;
          const start = startOf(object, bank);
          if (sid !== want || isize !== SIZE[object]) dropped.push({ chunk: `${id}/${sid}`, bank, reason: sid !== want ? 'not read' : `item size ${isize}` });
          else if (start == null) dropped.push({ object, bank, count, reason: 'a bank the TRITON Le has not' });
          else {
            for (let i = 0; i < count && start + i < COUNT[object]; i++) {
              const data = b.slice(q + 0x14 + i * isize, q + 0x14 + (i + 1) * isize);
              const pos = start + i;
              const banked = object === 'program' || object === 'combination';
              items.push({ object, data, bank: banked ? pos >> 7 : 0, index: banked ? pos & 127 : pos, name: nameOf(data) });
            }
          }
          q += 8 + ssize;
        }
      } else if (id === 'GLB1' && size === GLB) global = globalFromPcg(b.subarray(p + 8, p + 8 + size));
      else dropped.push({ chunk: id, reason: 'not read' });
      p += 8 + size;
    }
  } catch { return null; }
  if (global) items.push({ object: 'global', data: global, bank: 0, index: 0, name: null });
  return { kind: PCG_KINDS[6], items, dropped };
}

const BANKS = {
  program: [[0, 128], [1, 128], [2, 128], [3, 128]],
  combination: [[0, 128], [1, 128], [2, 128]],
  drumkit: [[0, 16], [1, 8]],
  arppattern: [[0, 200], [1, 16]],
};
const blank = (object) => { const d = new Uint8Array(SIZE[object]); d.fill(32, 0, 16); return d; };

/** A TRITON Le PCG of `items` ({ object, data, bank, index }; whole banks, a missing item blank, as Korg writes them). */
export function writeLePcg(items, { include } = {}) {
  const list = (items || []).filter(Boolean);
  const inc = new Set(include || ['program', 'combination', 'drumkit', 'arppattern', 'global'].filter((o) => list.some((it) => it.object === o)));
  const flat = {};
  for (const object of Object.keys(SIZE)) {
    flat[object] = new Array(COUNT[object]).fill(null);
    for (const it of list.filter((x) => x.object === object)) {
      if (!it.data || it.data.length !== SIZE[object]) throw new Error(`${object} data must be ${SIZE[object]} bytes`);
      const pos = object === 'program' || object === 'combination' ? (it.bank ?? 0) * 128 + (it.index ?? 0) : (it.index ?? 0);
      if (pos >= 0 && pos < COUNT[object]) flat[object][pos] = it.data;
    }
  }
  const chunks = [];
  for (const [id, [sid, object]] of Object.entries(SUB)) {
    if (!inc.has(object)) continue;
    let pos = 0;
    const subs = BANKS[object].map(([bank, n]) => {
      const out = new Uint8Array(0x14 + n * SIZE[object]);
      putId(out, 0, sid);
      putBe32(out, 4, n * SIZE[object] + 0x0c);
      putBe32(out, 8, n);
      putBe32(out, 0x0c, SIZE[object]);
      putBe32(out, 0x10, bank);
      for (let i = 0; i < n; i++, pos++) out.set(flat[object][pos] || blank(object), 0x14 + i * SIZE[object]);
      return out;
    });
    const body = new Uint8Array(subs.reduce((a, x) => a + x.length, 0));
    let at = 0;
    for (const x of subs) { body.set(x, at); at += x.length; }
    chunks.push([id, body]);
  }
  const g = list.find((it) => it.object === 'global');
  if (inc.has('global')) chunks.push(['GLB1', globalToPcg(g?.data || new Uint8Array(850))]);
  const total = 0x18 + chunks.reduce((a, [, d]) => a + 8 + d.length, 0);
  const out = new Uint8Array(total);
  putId(out, 0, 'KORG');
  out[4] = C;
  putId(out, 0x10, 'PCG1');
  putBe32(out, 0x14, total - 0x18);
  let p = 0x18;
  for (const [id, d] of chunks) { putId(out, p, id); putBe32(out, p + 4, d.length); out.set(d, p + 8); p += 8 + d.length; }
  return out;
}
