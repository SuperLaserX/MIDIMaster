// Technics SX-KN5000: plain data to start from, made here (not the unit's own panel memories).
import * as D from './technics-kn5000-data.js';

const put = (d, section, bytes, from = 0) => { bytes.forEach((v, i) => { d[D.place(section, from + i)] = v & 255; }); };
/** Sound, bank, volume, octave of the keyboard parts and the rhythm parts. The others: piano, volume 100. */
const FIRST = { 0: [0, 0, 110], 1: [100, 3, 80], 2: [6, 0, 90], 0x10: [6, 0, 100], 0x11: [24, 0, 100], 0x12: [100, 3, 100], 0x13: [40, 0, 110], 0x14: [240, 0, 110], 0x15: [6, 0, 100], 0x16: [40, 0, 110], 0x17: [0, 0, 118], 0x18: [0, 0, 118], 0x19: [0, 0, 118] };
export function initPanel() {
  const d = new Uint8Array(D.PANEL); d.set([0x5a, 0x5a, 0, 0, 0x48, 0x4b]);
  for (const [id, { at, size }] of Object.entries(D.SECTIONS)) { d[at - 2] = Number(id); d[at - 1] = size; }
  for (const s of [0x80, 0x9a]) { const { at, size } = D.SECTIONS[s]; d.set([255, 255], at + size); }
  D.putName(d, 'Init', D.NAME_AT); put(d, 0x78, [0, 0], 16);
  for (let p = 0; p <= 0x19; p++) {
    const [sound, bank, volume] = FIRST[p] ?? [0, 0, 100], off = p >= 0x10 && p !== 0x19;
    put(d, p, [sound, bank, 0, volume, p < 15 ? 0x35 : p === 15 ? 0x20 : p === 0x14 ? 0 : 0x15, 0, 0, 90, 64, 64, 128, 2, p < 3 ? 0 : p < 15 ? 0x20 : 0, off ? 0xc0 | (p - 0x10) : p === 0x19 ? 0xcf : p, p < 15 ? 128 : 0, 0, 0, p < 15 ? 128 : 0]);
  }
  for (const s of [0x44, 0x45, 0x46]) put(d, s, [0, 0, 0, 0x88, 0x80, 0x80]);
  put(d, 0x47, [255, 0, 0, 0, 0xc0, 0, 0xbc, 0xbc]); put(d, 0x43, [0x80, 64]); put(d, 0x48, [90, 0, 0, 0xe8, 0, 0, 0, 0, 120, 0]); put(d, 0x90, [1, 0, 0x67, 0, 0x40]); put(d, 0x60, [0, 0x80]);
  put(d, 0x61, [1, 30, 6, 0, 84, 75]); put(d, 0x63, [20, 35, 0, 11, 20, 50, 70]); put(d, 0x64, [0x4f, 1, 0xd8, 3, 0x98, 5, 0x18, 5, 0xd8, 84]); put(d, 0x65, [0x39, 50, 84]); put(d, 0x66, [0x58, 35, 3, 0x98, 84]);
  for (const s of [0x61, 0x63, 0x64, 0x65, 0x66]) put(d, s, [99], 22);
  put(d, 0x70, [6, 60, 5, 255, 0, 2, 4, 7]); put(d, 0x72, [0, 0, 0, 0x76, 0, 0, 0, 0x5a, 0x1d, 0x45, 0x1d, 0x33]); put(d, 0x92, [0, 0, ...Array(12).fill(128)]);
  put(d, 0x99, [0, 0, 182, 0, 64, 150, 136, 144, 145, 179, 0, 0, 0, 0, 0, 0, 0x82, 1, 2, 0x81, 0, 0x10, 0x11, 0x12, 0x13]); put(d, 0x80, [0, 0x0c, 4, 0x45, 0, 0x20, 0xfa, 0xdf, 0xbf, 1, 0, 0, 80]);
  put(d, 0x98, [0x40, 0, 0x80, 0x20, 0x76, 0, 0, 0x20, 0x5c, 1, 0x5a]); put(d, 0x93, [6, 0, 127, 127, 2, 5, 0x94, 0, 255, ...Array(16).fill(64), 63, 63, 255, 255, 255, 255]); put(d, 0x49, [5]);
  return d;
}
export const initMemory = () => D.panelToMemory(initPanel());
/** The store of the 80 panel memories, all empty. */
export function initStore() {
  const d = new Uint8Array(D.STORE); d.set([0x48, 0x4b, 0x20]); d.set([0, 0xc0, 3, 0x50], 12); d.fill(32, 16, D.HEAD);
  for (let b = 0; b < 10; b++) D.putName(d, `Bank ${b + 1}`, D.bankNameAt(b)); for (let n = 0; n < D.MEMORIES; n++) d.set(initMemory(), D.memoryAt(n)); return d;
}
