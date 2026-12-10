// A simulated MC-303 sound module (the demo and the tests): identity, an individual RQ1 answered with that one
// parameter (as the unit does), the 48 bulk (system and part images, nibbles) and the 49 bulk (as OS 1.03 sends it:
// without the LEVEL array), DT1 of individual parameters and of the 48 part images. The sequencer section does not
// answer yet.

import { dt1, checksum, addrToInt, intToAddr } from '../../core/midi/roland.js';
import * as SM from './roland-mc303-sm.js';

const { MODEL } = SM;
const A = (...b) => addrToInt(b);

/** How many bytes an individual RQ1 at `a` answers (0: no parameter there). */
export function paramSizeAt(a) {
  const [, aa, bb, cc] = intToAddr(a);
  if (aa === 0x40 && bb === 0x00) return cc === 0 ? 4 : [4, 5, 6, 0x7f].includes(cc) ? 1 : 0;
  if (aa === 0x40 && bb === 0x01) return cc === 0 || cc === 0x10 ? 16 : (cc >= 0x30 && cc <= 0x3f && cc !== 0x37) ? 1 : 0;
  if (aa === 0x40 && (bb & 0xf0) === 0x10) {
    if (cc === 0x00 || cc === 0x17) return 2;
    if ((cc >= 0x02 && cc <= 0x16) || (cc >= 0x19 && cc <= 0x23) || (cc >= 0x30 && cc <= 0x37) || cc === 0x39) return 1;
    if (cc >= 0x40 && cc <= 0x4b) return 12;
    return 0;
  }
  if (aa === 0x40 && (bb & 0xf0) === 0x20) return (cc & 15) <= 10 && cc < 0x60 ? 1 : 0;
  if (aa === 0x41 && (bb >> 4) <= 1 && (bb & 15) >= 1 && (bb & 15) <= 8) return 1;
  return 0;
}

export function mc303Simulator() {
  const mem = new Map();
  const sys = SM.systemDefaults();
  for (const [addr, size, off] of SM.SYSTEM_READS) for (let i = 0; i < size; i++) mem.set(addrToInt(addr) + i, sys[off + i]);
  const parts = SM.partsDefaults();
  for (let b = 0; b < 16; b++) for (let i = 0; i < 256; i++) mem.set(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127), parts[b * 256 + i]);
  const drums = SM.drumsDefaults();
  for (let m = 0; m < 2; m++) for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) mem.set(addrToInt(SM.drumAddr(m, k, n)), drums[SM.drumOffset(m, k, n)]);
  const get = (a) => mem.get(a) ?? 0;

  const blockData = (b) => Uint8Array.from({ length: 256 }, (_, i) => get(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127)));
  const drumData = () => { const d = new Uint8Array(SM.DRUMS_SIZE); for (let m = 0; m < 2; m++) for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) d[SM.drumOffset(m, k, n)] = get(addrToInt(SM.drumAddr(m, k, n))); return d; };
  function bulk48() {
    const nib = new Uint8Array(addrToInt([0, 0, 0x1d, 0x10]));
    const put = (off, bytes) => bytes.forEach((x, k) => { nib[off + 2 * k] = x >> 4; nib[off + 2 * k + 1] = x & 15; });
    put(0, [0, 4, 0x7f, 0x54, 0x7f, get(A(0, 0x40, 0, 5)), get(A(0, 0x40, 0, 6)), 0]);
    put(0x10, Array.from({ length: 128 }, (_, i) => get(A(0, 0x40, 1, i))));
    for (let b = 0; b < 16; b++) put(0x90 + SM.bulkIndexOf(b) * 0xe0, SM.partToBulk(blockData(b)));
    return nib;
  }
  const packets = (base, bytes) => {
    const out = [];
    for (let i = 0; i < bytes.length; i += 128) out.push(dt1(MODEL, 0x10, intToAddr(base + i), Array.from(bytes.subarray(i, i + 128))));
    return out;
  };

  return {
    mem,
    handle(d) {
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, d[2], 0x06, 0x02, 0x41, 0x03, 0x01, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]];
      if (d[1] !== 0x41 || d[3] !== MODEL[0] || d[4] !== MODEL[1] || ![0x10, 0x7f].includes(d[2])) return null;
      const body = Array.from(d.subarray(6, d.length - 2));
      if (checksum(body) !== d[d.length - 2]) return null;
      const a = addrToInt(body.slice(0, 4));
      if (d[5] === 0x11) {
        const [, aa, bb] = intToAddr(a);
        if (aa === 0x48 && a === A(0, 0x48, 0, 0)) return packets(a, bulk48());
        if (aa === 0x49 && (bb & 15) === 0 && intToAddr(a)[3] === 0) return packets(a, SM.drumsToBulk49(drumData(), bb >> 4));
        const n = paramSizeAt(a);
        if (!n) return null;
        return [dt1(MODEL, 0x10, intToAddr(a), Array.from({ length: n }, (_, i) => get(a + i)))];
      }
      if (d[5] === 0x12) {
        const data = body.slice(4);
        const [, aa] = intToAddr(a);
        if (aa === 0x48) {
          // a part image (or part of one): write its parameters
          const nib = bulk48();
          data.forEach((x, i) => { nib[a - A(0, 0x48, 0, 0) + i] = x & 15; });
          for (let b = 0; b < 16; b++) {
            const off = 0x90 + SM.bulkIndexOf(b) * 0xe0;
            const img = Uint8Array.from({ length: 112 }, (_, k) => (nib[off + 2 * k] << 4) | nib[off + 2 * k + 1]);
            const bd = SM.partFromBulk(img);
            for (let i = 0; i < 256; i++) mem.set(A(0, 0x40, (i < 128 ? 0x10 : 0x20) | b, i & 127), bd[i]);
          }
          return [];
        }
        data.forEach((x, i) => mem.set(a + i, x));
        return [];
      }
      return null;
    },
  };
}
