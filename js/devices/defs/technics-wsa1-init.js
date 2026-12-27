// Technics WSA1: plain data to start from, made here (not from the unit's own sounds).
import * as D from './technics-wsa1-data.js';
const put = (d, o, l) => { for (const [k, v] of Object.entries(l)) d[o + Number(k)] = v & 255; };
const EQ = [216, 2, 88, 4]; // 500 Hz and 2 kHz, 0 dB
function effects(d, a, b, c) { d.set([1, 99, 30, 6, 0, 84], a); d.set(EQ, a + 17); d[a + 22] = 255; d.set([1, 99, 30, 6, 0, 84], b); d[b + 22] = 255; d.set([20, 35, 11, 20, 50, 70], c); d.set(EQ, c + 17); d[c + 21] = 255; }
/** One modelling block: a waveform, no resonator effect. */
function model(d, m, wave) {
  put(d, m, { 0: 127, 1: 127, 2: 127, 11: 9, 12: 1, 13: 125, 15: 84, 20: 100, 22: 255, 25: 60, 27: 127, 32: 255, 37: 60, 39: 127 });
  for (let k = 0; k < 4; k++) { d[m + 3 + 2 * k] = wave >> 8; d[m + 4 + 2 * k] = wave & 255; }
}
function envelopes(d, o) { put(d, o, { 48: 60, 50: 127, 40: 50, 41: 100, 42: 50, 43: 100, 44: 20, 65: 50, 67: 50, 11: 50, 13: 50 }); }
function sound() {
  const d = new Uint8Array(D.SIZE); D.putName(d, 'Init');
  put(d, 0, { 16: 16, 17: 1, 85: 8, 86: 121, 135: 1, 137: 40, 138: 0x11 });
  for (let i = 0; i < 9; i++) d[20 + 3 * i + (i > 4 ? 2 : 0) + 1] = 128;
  for (let i = 0; i < 12; i++) d[49 + 3 * i + 1] = 128;
  put(d, 20, { 0: 0x55, 1: 129, 2: 127 }); put(d, 23, { 0: 0x55, 1: 132, 2: 40 });
  for (let k = 0; k < 12; k++) put(d, 87 + 4 * k, { 1: 70 });
  effects(d, 140, 163, 186);
  for (let t = 0; t < 4; t++) {
    const o = 217 + 81 * t; put(d, o, { 1: 64, 2: 0, 3: 0, 19: 60, 23: 110, 24: 20, 25: 96, 26: 60, 28: 127, 32: 127, 33: 127, 36: 127, 37: 127, 54: 97, 57: 60, 59: 127, 73: 60, 77: 110, 78: 2, 79: 60, 80: 7 });
    envelopes(d, o); model(d, 541 + 43 * t, 0);
  }
  return d;
}
function kit() {
  const d = new Uint8Array(D.KIT); D.putName(d, 'Init Kit'); put(d, 0, { 82: 0x11 });
  for (let i = 0; i < 9; i++) d[17 + 3 * i + (i > 4 ? 2 : 0) + 1] = 128;
  for (let i = 0; i < 12; i++) d[46 + 3 * i + 1] = 128;
  effects(d, 84, 107, 130); for (let n = 0; n < 128; n++) { d[152 + 2 * n] = 0; d[153 + 2 * n] = 80; }
  return d;
}
function note() {
  const d = new Uint8Array(D.NOTE); D.putName(d, 'Init', 0, 13); put(d, 0, { 13: 1, 15: 1, 17: 40 });
  for (const o of [18, 41]) { put(d, o, { 1: 64, 3: 80, 6: 100, 7: 20, 8: 96, 10: 50, 12: 50, 17: 96 | 1, 19: 127, 20: 2, 21: 60, 22: 7 }); }
  for (const m of [64, 107]) { model(d, m, 64); put(d, m, { 25: 128, 26: 0, 27: 0, 28: 0, 37: 128, 38: 0, 39: 0, 40: 0 }); } return d;
}
function partInto(d, o, ch) { put(d, o, { 3: 127, 7: 40, 8: 64, 9: 64, 10: 128, 11: 2, 12: 8, 13: 0xc0 | ch, 14: 128, 15: 128, 17: 128, 18: 128, 19: 128, 20: 128, 30: 30, 35: 1, 37: 24, 40: 127, 42: 127, 43: 0x60, 44: 11, 46: 63, 47: 16, 48: 132, 51: 0x70, 52: 0xb7, 54: 63, 55: 64, 56: 1, 57: 2, 58: 1 }); }
function combi(c = new Uint8Array(D.COMBI)) {
  c.set([0x78, 0x10]); D.putName(c, 'Init Combi', 2); c.set([0x60, 0x0c], 18); c.set([0x61, 0x1e], 32); c.set([0x62, 0x1e], 64); c.set([0x63, 0x1e], 96); effects(c, 34, 66, 98);
  for (let p = 0; p < 8; p++) { c[128 + 64 * p] = p; c[129 + 64 * p] = 30; partInto(c, 130 + 64 * p, p); c[130 + 64 * p + 13] |= 32; c[130 + 64 * p + 30] = 0; }
  c.set([8, 0x1e], 640); for (let i = 0; i < 12; i++) c[644 + i] = 128; c.set([0x79, 0x2c], 656); c[658] = 64; c.set([216, 1, 88, 4, 0x11], 659); return c;
}
function dump() {
  const d = new Uint8Array(D.DUMP + 2); d.set([0x5a, 0x5a, 1, 0, 0x57, 0x41, 0x30]); d.set(combi(), 32); D.putName(d, '', 34); d[2276] = 0x22; d[2311] = 28;
  for (let p = 8; p < 32; p++) partInto(d, 738 + 64 * (p - 8), p); for (let p = 0; p < 8; p++) d[162 + 64 * p + 13] |= 32;
  put(d, 0, { 2354: 8, 2357: 2, 2394: 8, 2396: 80, 2399: 5, 2400: 20 }); return d;
}
export const initSound = sound, initKit = kit, initNote = note, initCombi = combi, initDump = dump;
