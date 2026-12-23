// Clavia Nord Electro 2 (OS 3.04): messages, byte form, controllers. Read off the unit's OS run in an emulator;
// evidence: docs/devices/clavia-nordelectro2.md. A program is 63 values here, one byte each, in the unit's own order.
export const range = (n) => Array.from({ length: n }, (_, i) => i);

export const SIZE = 63, COUNT = 48;
export const INSTRUMENT = 0, PERC = 19, PERC_HARM = 20, PERC_MODE = 21, VIB_UP = 22, VIB_LOW = 23, VIB_TYPE = 24, SPLIT = 25, MANUAL = 26, OCT_UP = 27, OCT_LOW = 28, OCT_PIANO = 29, PIANO = 30, SUBTYPE = 31;
export const PRES_FREQ = 32, PRES_AMOUNT = 33, PRES_ON = 34, MOD = 35, FX = 39, DRIVE = 43, FAST = 45, STOP = 46, TREBLE = 48, BASS = 49, SPLIT_POINT = 54, LEVEL = 62;
/** Sections that are switched on for organ sounds and for piano sounds apart: [organ, piano]. */
export const ON = { mod: [38, 57], fx: [42, 58], drive: [44, 59], rotary: [47, 60], eq: [50, 61] };
export const drawbar = (n, lower) => 1 + 2 * n + (lower ? 1 : 0); // n 0-8: 16' to 1'

/** Highest value of each parameter (table 13D29C) and its controller (table 1318D4). */
export const MAX = [1, ...Array(18).fill(8), 1, 1, 3, 1, 1, 5, 1, 1, 4, 4, 4, 127, 127, 127, 127, 1, 5, 127, 127, 1, 5, 127, 127, 1, 127, 1, 1, 1, 1, 127, 127, 1, 1, 1, 1, 127, 127, 3, 1, 1, 1, 1, 1, 127];
export const CC = [13, 16, 70, 17, 71, 18, 72, 19, 73, 20, 74, 21, 75, 22, 76, 23, 77, 24, 78, 87, 95, 88, 85, 86, 84, 25, 26, 27, 28, 29, 12, 44, 30, 31, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 82, 83, 81, 113, 114, 115, 116, 117, 118, 119, 89, 90, 91, 92, 93, 94, 96, 7];
const PARAM_OF = new Map(CC.map((c, i) => [c, i]));

/** The controller value the unit sends for v, and what it makes of one it receives. */
export const toCc = (p, v) => Math.min(127, Math.ceil(v * 127 / MAX[p]));
export const fromCc = (p, x) => (MAX[p] === 127 ? x : ((MAX[p] + 1) * x) >> 7);
export const controllerFor = (p, d) => [CC[p], toCc(p, d[p])];
/** Apply a received controller to d; false when it is none of the program's. */
export function applyController(d, cc, x) { const p = PARAM_OF.get(cc); if (p == null) return false; d[p] = fromCc(p, x); return true; }

export const clean = (d) => Uint8Array.from({ length: SIZE }, (_, i) => Math.min(MAX[i], Math.max(0, d[i] || 0)));
export function initProgram() {
  const d = new Uint8Array(SIZE); d[INSTRUMENT] = 1;
  [8, 8, 8].forEach((v, n) => { d[drawbar(n)] = v; d[drawbar(n, true)] = v; });
  d[OCT_UP] = d[OCT_LOW] = d[OCT_PIANO] = 2; d[PIANO] = 2; d[SUBTYPE] = 1; d[PERC_MODE] = 2; d[VIB_TYPE] = 5;
  d[PRES_FREQ] = d[PRES_AMOUNT] = d[TREBLE] = d[BASS] = 64; for (const p of [36, 37, 40, 41]) d[p] = 64; d[LEVEL] = 100;
  return d;
}

// ---- the 32 bytes the unit keeps: 232 bits of values (highest bit first, each as wide as its maximum), version, sum
const WIDTH = MAX.map((m) => m.toString(2).length);
export const VERSION = 2, STORED = 32;
export function pack(d) {
  const o = new Uint8Array(STORED); let at = 0;
  WIDTH.forEach((w, i) => { for (let k = w - 1; k >= 0; k--, at++) if ((d[i] >> k) & 1) o[at >> 3] |= 128 >> (at & 7); });
  o[29] = VERSION; let s = 0; for (let i = 0; i < 30; i++) s += o[i]; s = ~s & 0xffff; o[30] = s >> 8; o[31] = s & 255; return o;
}
export function sumOk(b) { let s = 0; for (let i = 0; i < 30; i++) s += b[i]; return ((~s & 0xffff) === ((b[30] << 8) | b[31])); }
export function unpack(b) {
  const d = new Uint8Array(SIZE); let at = 0;
  WIDTH.forEach((w, i) => { let v = 0; for (let k = 0; k < w; k++, at++) v = v * 2 + ((b[at >> 3] >> (7 - (at & 7))) & 1); d[i] = v; });
  if (b[29] === 1) { // OS 1 had one switch per section, for both instruments (the unit's conversion, 10CFAE)
    d[57] = d[38]; d[58] = d[42]; d[59] = d[44]; d[61] = d[50];
    if (d[INSTRUMENT] === 1) d[60] = 0; else { d[60] = d[47]; d[47] = 1; }
  }
  return clean(d);
}

// ---- messages: F0 33 <ID, any> 08 <type> 00 00 <number> <32 bytes>, 35 bytes in 7-bit form, F7
export const ID = 0x7f, MODEL = 8, EDIT = 0x20, STORE = 0x21, LENGTH = 46;
function to7(b) { const o = []; for (let i = 0; i < b.length; i += 7) { let h = 0; const g = Array.from(b.slice(i, i + 7)); g.forEach((v, k) => { h |= (v & 1) << k; }); o.push(h, ...g.map((v) => v >> 1)); } return o; }
function from7(a) { const o = []; for (let i = 0; i < a.length; i += 8) for (let k = 1; k < 8 && i + k < a.length; k++) o.push((a[i + k] << 1) | ((a[i] >> (k - 1)) & 1)); return Uint8Array.from(o); }
export const encodeProgram = (type, number, d) => [0xf0, 0x33, ID, MODEL, type, ...to7(Uint8Array.from([0, 0, type === STORE ? number : 0, ...pack(clean(d))])), 0xf7];
const own = (r) => r?.[0] === 0xf0 && r[1] === 0x33 && r[3] === MODEL;
export const isOurs = own;
/** A program dump that is whole: its length, its sum and a version this format has. */
export function isProgram(r) {
  if (!own(r) || (r[4] !== EDIT && r[4] !== STORE) || r.length !== LENGTH) return false;
  const b = from7(r.slice(5, -1)); return sumOk(b.subarray(3)) && (b[32] === 1 || b[32] === VERSION);
}
export const numberOf = (r) => from7(r.slice(5, 13))[2];
export const decodeProgram = (r) => unpack(from7(r.slice(5, -1)).subarray(3, 35));
export const askVersion = () => [0xf0, 0x33, ID, MODEL, 0x00, 0xf7];
export const isVersion = (r) => own(r) && r[4] === 0x01 && r.length === 12;
/** The answer: OS version and which of the three models. */
export const versionOf = (r) => ({ os: `${r[5]}.${String(r[6]).padStart(2, '0')}`, model: r[10] });
