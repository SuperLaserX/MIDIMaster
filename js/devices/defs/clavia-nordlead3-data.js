// Nord Lead 3 and Nord Rack 3 (OS 1.20): the messages, and a program or performance as one byte per field.
//
//   F0 33 <ID> 09 <type> <spec1> <spec2> <16 name> <category> <15 spare> <version, 2 x 7 bits> <bit stream, 7 bits a byte> F7
//   types: 20 program in slot, 21 stored program (bank, number), 28 / 29 the same for performances, 30 / 31 / 38 / 39 ask for them
//   ID: the unit takes 7F whatever its own Instr. SysEx ID is, and answers with its own (7F for All, else the number minus 1)
//
// The stream packs values of 1 to 8 bits, highest bit first (docs/devices/clavia-nordlead3.md has the table and the evidence).
// Here a program is 250 bytes: 0-103 the OS's 104 parameters in its own order, 104-207 the morph ranges (4 sources x 26),
// 208 notes in the chord memory, 209-232 the notes, 233 the category, 234-249 the name.
// A performance is 1056: 0-39 its settings, 40-55 its name, then the four slots' programs.
export const range = (n) => Array.from({ length: n }, (_, i) => i);

/** First bit and size of each of the 104 parameters, in the order of the OS's own table (code 12F66C). */
const BITS = [
  ...range(38).map((i) => [16 + 7 * i, 7]), [282, 8], [290, 8], ...range(8).map((i) => [298 + 7 * i, 7]), // 38, 39: never read by the OS
  [354, 4], [358, 4], [362, 5], [367, 3], [370, 3], [373, 1], [374, 3], [377, 1], [378, 1], [379, 1], [380, 3], [383, 3], [386, 4], [390, 2], [392, 2], [394, 2], [396, 3], [399, 4], [403, 2],
  [405, 2], [407, 2], [409, 2], [411, 4], [415, 1], [416, 1], [417, 3], [420, 2], [422, 1], [423, 1], [424, 1], [425, 1], [426, 1], [427, 1], [428, 1], [429, 1], [430, 3], [433, 1], [434, 1],
  [435, 1], [436, 1], [437, 1], [438, 2], [440, 2], [442, 1], [443, 1], [444, 1], [445, 1], [446, 3], [449, 1], [450, 3], [453, 3], [456, 3], [459, 8], [467, 8], [475, 1], [476, 2],
];
/** The highest value of each (the OS cuts higher ones down to it). */
export const MAX = [
  ...range(38).map(() => 127), 1, 1, 127, 127, 127, 100, 127, 127, 127, 96, 15, 4, 7, 3, 5, 1, 5, 1, 1, 1, 5, 5, 11, 2, 1, 1, 5, 11, 2, 1, 1, 1, 11, 1, 1, 5, 2, 1, 1, 1, 1, 1, 1, 1, 1, 5, 1, 1, 1, 1, 1, 2, 2,
  1, 1, 1, 1, 4, 1, 3, 3, 1, 255, 255, 1, 2,
];
export const MORPH = 104; // 4 x 26 signed bytes: mod wheel, aftertouch, velocity, keyboard
export const CHORD = 208;
export const NOTES = 209;
export const CATEGORY = 233;
export const NAME = 234;
export const SIZE = 250;
export const PERF_NAME = 40;
export const PERF_SOUND = 56;
export const PERF_SIZE = PERF_SOUND + 4 * SIZE;
export const OS = 120;
const OLDEST = 102; // sounds of OS 1.01 and before: the unit works their knobs out anew with curves of its own
const FIELDS = [...BITS.map(([at, n], i) => [i, at, n]), ...range(104).map((i) => [MORPH + i, 478 + 8 * i, 8]), [CHORD, 1310, 4], ...range(24).map((i) => [NOTES + i, 1314 + 8 * i, 8]), [CATEGORY, 1510, 4]];

const LEN = { program: 261, performance: 1024 };
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x33 && raw[3] === 0x09 && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => isOurs(raw) && raw.length === LEN.program && (raw[4] === 0x20 || raw[4] === 0x21);
export const isPerf = (raw) => isOurs(raw) && raw.length === LEN.performance && (raw[4] === 0x28 || raw[4] === 0x29);
export const isAsk = (raw) => isOurs(raw) && raw.length === 8 && raw[4] >= 0x30 && raw[4] <= 0x39;
export const versionOf = (raw) => (raw[39] << 7) | raw[40];
export const known = (raw) => versionOf(raw) >= OLDEST && versionOf(raw) <= OS;

/** The 8-bit bytes of the stream, and back. */
function unpack(raw) {
  const o = new Uint8Array(Math.floor((raw.length - 42) * 7 / 8));
  for (let i = 0; i < o.length; i++) { const b = i * 8, k = 41 + Math.floor(b / 7), s = b % 7; o[i] = ((raw[k] << (s + 1)) | (raw[k + 1] >> (6 - s))) & 255; }
  return o;
}
function pack(bytes) {
  const o = []; let acc = 0, n = 0;
  for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= 7) { n -= 7; o.push((acc >> n) & 127); } acc &= (1 << n) - 1; }
  if (n) o.push((acc << (7 - n)) & 127);
  return o;
}
const peek = (d, at, n) => { let v = 0; for (let i = at; i < at + n; i++) v = (v << 1) | ((d[i >> 3] >> (7 - (i & 7))) & 1); return v; };
const poke = (d, at, n, v) => { for (let i = 0; i < n; i++) if ((v >> (n - 1 - i)) & 1) d[(at + i) >> 3] |= 128 >> ((at + i) & 7); };
const sum = (d, n) => { let s = 0; for (let i = 0; i < n; i++) s += d[i]; return s & 255; };

/** Categories were numbered anew in OS 1.12, 1.14, 1.16 and 1.18 (the OS's own routine 10A36C and its tables 12E70C, 12E718). */
export function categoryFrom(c, version) {
  return version >= 118 ? Math.min(c, 14) : OLD_CATS[version < 112 ? 0 : version < 114 ? 1 : version < 116 ? 2 : 3][c];
}
const OLD_CATS = [[14, 11, 10, 9, 7, 2, 8, 0, 5, 4, 6, 12, 14, 14, 14, 14], [11, 10, 9, 7, 2, 8, 0, 5, 4, 6, 12, 14, 14, 14, 14, 14], [11, 3, 5, 10, 9, 7, 2, 8, 0, 4, 1, 6, 12, 14, 14, 14], [11, 3, 5, 10, 9, 7, 2, 8, 0, 4, 1, 6, 12, 13, 14, 14]];

const text = (raw, at) => { const o = new Uint8Array(16); for (let i = 0; i < 16; i++) o[i] = raw[at + i] >= 32 && raw[at + i] < 127 ? raw[at + i] : 0; const end = o.indexOf(0); if (end >= 0) o.fill(0, end); return o; };

/** One program's fields from its bits (`d` starts with the two version bytes). */
function fields(d, version) {
  const o = new Uint8Array(SIZE);
  for (const [i, at, n] of FIELDS) o[i] = peek(d, at, n);
  o[CATEGORY] = categoryFrom(o[CATEGORY], version);
  if (version < 110) { o[51] = 0; o[50] = 1; o[49] = 0; o[48] = 15; o[100] = 255; o[101] = 255; } // no arpeggio modes before OS 1.10
  if (version < 106 && !o[94]) o[26] = 0;
  return clean(o);
}
/** Every value in its range, as the OS leaves it. */
export function clean(src) {
  const d = Uint8Array.from(src).slice(0, SIZE);
  for (let i = 0; i < 104; i++) if (d[i] > MAX[i]) d[i] = MAX[i];
  if (d[CATEGORY] > 14) d[CATEGORY] = 14;
  if (!d[CHORD]) { d[CHORD] = 2; d[NOTES] = 0; d[NOTES + 1] = 7; } // the OS's own rule: an empty chord becomes a fifth
  d.fill(0, NOTES + d[CHORD], NOTES + 24);
  return d;
}
const bitsOf = (p) => { const d = new Uint8Array(191); d[1] = OS; for (const [i, at, n] of FIELDS) poke(d, at, n, p[i]); d[190] = sum(d, 190); return d; };

const tooOld = (raw) => { throw new Error(versionOf(raw) > OS ? `This was saved by a newer OS (${(versionOf(raw) / 100).toFixed(2)}) than 1.20.` : 'This was saved by an OS before 1.02. Send the file to the unit, then read it back: the unit converts it.'); };
export function decodeProgram(raw) {
  if (!known(raw)) tooOld(raw);
  const v = versionOf(raw), o = fields(unpack(raw), v);
  if (v >= 118) o[CATEGORY] = Math.min(14, raw[23]); // since OS 1.18 the byte in the header counts, not the one in the bits
  o.set(text(raw, 7), NAME);
  return o;
}
export function decodePerf(raw) {
  if (!known(raw)) tooOld(raw);
  const v = versionOf(raw), d = unpack(raw), o = new Uint8Array(PERF_SIZE);
  o.set(d.subarray(2, 42), 0); o.set(text(raw, 7), PERF_NAME);
  for (let s = 0; s < 4; s++) {
    const one = new Uint8Array(191); one.set(d.subarray(106 + 188 * s, 294 + 188 * s), 2);
    const p = fields(one, v); p.set(text(d, 42 + 16 * s), NAME); o.set(p, PERF_SOUND + s * SIZE);
  }
  return cleanPerf(o);
}
const PERF_MAX = { 1: 3, 2: 16, 3: 16, 4: 16, 5: 16, 6: 5, 7: 5, 8: 5, 9: 5, 10: 127, 11: 1, 23: 2, 24: 1, 25: 1, 36: 13, 37: 15, 38: 24, 39: 24, 0: 15, 12: 15, 13: 15, 14: 15, 15: 7, 16: 127, 17: 7, 18: 127, 19: 7, 20: 127, 21: 7, 22: 127 };
export function cleanPerf(src) {
  const d = Uint8Array.from(src).slice(0, PERF_SIZE);
  for (const [i, max] of Object.entries(PERF_MAX)) if (d[i] > max) d[i] = max;
  for (let s = 0; s < 4; s++) d.set(clean(d.subarray(PERF_SOUND + s * SIZE, PERF_SOUND + (s + 1) * SIZE)), PERF_SOUND + s * SIZE);
  return d;
}

const head = (id, type, a, b, name, category = 0) => [0xf0, 0x33, id, 0x09, type, a, b, ...name, category, ...new Array(15).fill(0), OS >> 7, OS & 127];
export const encodeProgram = (id, type, a, b, src) => { const p = clean(src); return [...head(id, type, a, b, p.subarray(NAME, NAME + 16), p[CATEGORY]), ...pack(bitsOf(p)), 0xf7]; };
export function encodePerf(id, type, a, b, src) {
  const p = cleanPerf(src), d = new Uint8Array(859); d[1] = OS; d.set(p.subarray(0, 40), 2);
  for (let s = 0; s < 4; s++) { const one = p.subarray(PERF_SOUND + s * SIZE, PERF_SOUND + (s + 1) * SIZE); d.set(one.subarray(NAME, NAME + 16), 42 + 16 * s); d.set(bitsOf(one).subarray(2, 190), 106 + 188 * s); }
  d[858] = sum(d, 858);
  return [...head(id, type, a, b, p.subarray(PERF_NAME, PERF_NAME + 16)), ...pack(d), 0xf7];
}
export const ask = (id, type, a = 0, b = 0) => [0xf0, 0x33, id, 0x09, type, a, b, 0xf7];

const putName = (d, at, s) => { for (let i = 0; i < 16; i++) d[at + i] = i < s.length ? s.charCodeAt(i) : 0; };
export const nameAt = (d, at) => { let s = ''; for (let i = 0; i < 16 && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s.trim(); };
export const withName = (src, at, s) => { const d = Uint8Array.from(src); putName(d, at, s); return d; };

/** A plain sawtooth sound with everything else at rest. */
export function initProgram() {
  const d = new Uint8Array(SIZE);
  const set = { 1: 64, 2: 64, 6: 64, 8: 64, 12: 127, 13: 20, 14: 100, 17: 127, 18: 20, 23: 127, 25: 127, 37: 127, 41: 64, 42: 64, 47: 48, 48: 15, 50: 1, 74: 2, 95: 2, 100: 255, 101: 255, 44: 40, 45: 70, 46: 70, [CHORD]: 2, [NOTES + 1]: 7, [CATEGORY]: 14 };
  for (const [i, v] of Object.entries(set)) d[i] = v;
  putName(d, NAME, 'Init');
  return d;
}
export function initPerf() {
  const d = new Uint8Array(PERF_SIZE);
  d[0] = 1; for (let s = 0; s < 4; s++) { d[2 + s] = s; d.set(initProgram(), PERF_SOUND + s * SIZE); }
  d[10] = 60; d[12] = d[13] = d[14] = 15; d[36] = 90 >> 4; d[37] = 90 & 15; d[38] = d[39] = 2;
  putName(d, PERF_NAME, 'Init');
  return d;
}

// ------------------------------------------------------------------ controllers
/** Parameter -> controller number, from the OS's receive table. The rest have none and travel in a program dump. */
export const CC_OF = {
  0: 79, 1: 78, 2: 33, 3: 102, 4: 8, 5: 70, 6: 19, 7: 22, 8: 23, 9: 25, 10: 73, 11: 36, 12: 37, 13: 72, 14: 71, 15: 38, 16: 39, 17: 40, 18: 41, 19: 26, 20: 27, 21: 29, 22: 43, 23: 74, 24: 42, 25: 59, 26: 53, 27: 114,
  28: 115, 29: 116, 30: 117, 31: 118, 32: 119, 33: 93, 34: 95, 35: 90, 36: 96, 37: 97, 40: 5, 41: 50, 42: 54, 43: 55, 44: 98, 45: 99, 46: 100, 47: 14, 52: 30, 53: 35, 54: 31, 55: 103, 56: 34, 57: 104, 58: 105,
  59: 20, 60: 21, 61: 82, 62: 83, 63: 84, 64: 85, 65: 24, 66: 87, 67: 88, 68: 89, 69: 108, 70: 28, 71: 109, 72: 110, 73: 44, 81: 44, 83: 44, 74: 58, 75: 45, 76: 46, 77: 62, 78: 107, 79: 101, 80: 63, 82: 61, 84: 60,
  85: 81, 86: 86, 87: 52, 88: 106, 89: 65, 90: 56, 91: 15, 92: 47, 94: 16, 95: 17, 96: 112, 102: 111, 103: 94,
};
const PARAM_OF = new Map(Object.entries(CC_OF).map(([p, cc]) => [cc, Number(p)]));
const FILTER_CC = 44; // filter mode and type in one: single types 0-5 (parameter 73), multi types 6-11 (parameter 83)
/** The controller (number and value) that sets parameter p as program d has it, or null. */
export function controllerFor(p, d) {
  const cc = CC_OF[p];
  if (cc == null) return null;
  const [v, top] = cc === FILTER_CC ? [d[81] ? 6 + d[83] : d[73], 11] : [d[p], MAX[p]];
  return [cc, top === 127 ? v : Math.ceil(v * 127 / top)];
}
/** What a received controller does to program d (changed in place): true when it is one of the program's. */
export function applyController(d, cc, v) {
  const at = (top) => (top === 127 ? v : Math.floor(v * (top + 1) / 128));
  if (cc === FILTER_CC) { const n = at(11); d[81] = n > 5 ? 1 : 0; d[n > 5 ? 83 : 73] = n % 6; return true; }
  const p = PARAM_OF.get(cc);
  if (p == null) return false;
  d[p] = at(MAX[p]);
  return true;
}
