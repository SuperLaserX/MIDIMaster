// The Jomox Alpha Base Mk II's kit and pattern as its messages carry them, from its OS (P16 code of the Dream processor, run
// in an emulator: tools/jomox/alphabase.mjs; docs/devices/jomox-alphabase-mk2.md). The unit's memory is made of 16-bit
// words; here each word is two bytes, the high one first. Word addresses are those of the OS (the kit at 26B1h, the
// pattern at 0E04h), so they can be looked up in the doc. The first Alpha Base (jomox-alphabase.js) has the same layout, each
// kit word 622h lower in its OS, and another product byte: messages(0x5d).
export const KIT_WORDS = 0xf8, PATTERN_WORDS = 0x58e, KIT_BASE = 0x26b1;
export const KIT = KIT_WORDS * 2, PATTERN = PATTERN_WORDS * 2;
export const KITS = 128, PATTERNS = 64, BANK = 16, DUMPED = 16; // the panel's "all" dumps send the first 16

/** The instruments in the order of the channels, encoders and pattern words. */
export const INSTRUMENTS = [
  { key: 'kd', label: 'Kick Drum', short: 'KD' }, { key: 'mb', label: 'MBrane', short: 'MB' }, { key: 'ch', label: 'Closed HH', short: 'CH' },
  { key: 'oh', label: 'Open HH', short: 'OH' }, { key: 'cp', label: 'Clap', short: 'CP' }, { key: 'rm', label: 'Rim', short: 'RM' },
  { key: 'cr', label: 'Crash', short: 'CR' }, { key: 'rd', label: 'Ride', short: 'RD' }, { key: 'x1', label: 'X1', short: 'X1' },
  { key: 'x2', label: 'X2', short: 'X2' }, { key: 'fm', label: 'FM', short: 'FM' },
];

// ------------------------------------------------------------------ words
export const word = (d, i) => d[2 * i] << 8 | d[2 * i + 1];
export const setWord = (d, i, v) => { d[2 * i] = v >> 8 & 255; d[2 * i + 1] = v & 255; };
/** The byte of kit word `addr` (an address of the OS). */
export const at = (addr) => (addr - KIT_BASE) * 2;
export const kitWord = (d, addr) => word(d, addr - KIT_BASE);
export const setKitWord = (d, addr, v) => setWord(d, addr - KIT_BASE, v);

// ------------------------------------------------------------------ messages
// F0 31 3F 5F tt 55, every word as three 7-bit bytes, F7. tt 1 a kit, 2 a pattern, 3 a sample (written to flash: this editor
// sends none). The manual prints 7F for the third byte: the OS sends 3F and takes only that; 7F starts an OS update and is
// never sent. Nothing says which number a kit or pattern was, and there is no request.
// product: 5F the Mk II, 5D the first model.
export function messages(product) {
  const HEAD = [0xf0, 0x31, 0x3f, product];
  const TYPES = { 1: KIT_WORDS, 2: PATTERN_WORDS };
  const isOurs = (b) => b.length > 5 && (b[2] === HEAD[2] || b[2] === 0x7f) && HEAD.every((v, i) => i === 2 || b[i] === v);
  const typeOf = (b) => (isOurs(b) && b[2] === HEAD[2] && b[5] === 0x55 ? b[4] : -1);
  const lengthOf = (type) => 6 + TYPES[type] * 3 + 1;
  const isDump = (b, type) => { const t = typeOf(b); return !!TYPES[t] && (!type || t === type) && b.length === lengthOf(t) && b[b.length - 1] === 0xf7; };
  function dumpOf(type, d) {
    const n = TYPES[type], b = new Uint8Array(lengthOf(type));
    b.set([...HEAD, type, 0x55]);
    for (let i = 0; i < n; i++) { const w = word(d, i); b[6 + 3 * i] = w >> 14; b[7 + 3 * i] = w >> 7 & 127; b[8 + 3 * i] = w & 127; }
    b[b.length - 1] = 0xf7;
    return b;
  }
  function dataOf(b) {
    const n = TYPES[b[4]], d = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) setWord(d, i, (b[6 + 3 * i] & 3) << 14 | (b[7 + 3 * i] & 127) << 7 | b[8 + 3 * i] & 127);
    return d;
  }
  const kitDump = (d) => dumpOf(1, d), patternDump = (d) => dumpOf(2, d);
  return { isOurs, typeOf, lengthOf, isDump, dumpOf, dataOf, kitDump, patternDump };
}
export const { isOurs, typeOf, lengthOf, isDump, dumpOf, dataOf, kitDump, patternDump } = messages(0x5f);

// ------------------------------------------------------------------ a kit
const NAME = 0x27a0, LETTERS = 16;
/** The name: sixteen characters, two in a word, the low byte first. */
export const nameOf = (d) => Array.from({ length: LETTERS }, (_, i) => { const w = kitWord(d, NAME + (i >> 1)), c = i & 1 ? w >> 8 : w & 255; return c > 31 && c < 127 ? String.fromCharCode(c) : ' '; }).join('').trimEnd();
export function setName(d, name) {
  const t = String(name ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, LETTERS).padEnd(LETTERS);
  for (let i = 0; i < LETTERS; i += 2) setKitWord(d, NAME + (i >> 1), t.charCodeAt(i) | t.charCodeAt(i + 1) << 8);
  return d;
}
/** The sampled instruments' blocks. */
export const SAMPLERS = { ch: 0x26d6, oh: 0x26eb, cp: 0x2700, rm: 0x2715, cr: 0x272a, rd: 0x273f }, EXTRA = { x1: 0x2754, x2: 0x2760 };
/** A plain kit of our own: every drum sounds, dry, in the middle. */
export function initKit() {
  const d = new Uint8Array(KIT), w = (a, ...v) => v.forEach((x, i) => setKitWord(d, a + i, x));
  w(0x26b1, 60 << 5, 36, 64 << 5, 20 << 5, 64, 40, 20, 0, 40 << 8 | 110, 64, 64);
  w(0x26c2, 50, 64 << 5, 62, 64 << 5, 0, 0, 30, 50, 80 << 5, 40 << 8 | 100, 64);
  let n = 1;
  for (const [key, a] of Object.entries(SAMPLERS)) {
    w(a, n++, 0, 255, 0x4000, 55, 40 << 8 | 100, 127);
    w(a + 10, 0, key === 'ch' ? 40 : 80, 127, 40);
  }
  for (const a of Object.values(EXTRA)) w(a, n + 1, 0, 255, 0x4000, 55, 40 << 8 | 100), n++;
  w(0x276c, 36 << 8 | 48, 60 << 8 | 72, 30 << 8, 0, 0, 0, 0, 0, 50, 40, 40, 40, 127 << 8, 0, 60 << 8, 0, 0x0004, 0x070c, 0x1013, 5, 90);
  w(0x2781, 64, 100, 20, 80);
  w(0x2790, 64, 40, 0, 64, 80, 0x7f00, 0x7f00, 0x7f00, 0x7f00, 0x7f00, 0x7f00, 0x7f00, 0x7f00, 0x3f00, 0x3f00, 0x3f00);
  return setName(d, 'Init');
}

// ------------------------------------------------------------------ a pattern
export const STEPS = 64, TRACKS = 11, REC = 0x16;
/** Steps: two words an instrument. The first: on, pitch, accent, roll; the second: the first Edit Lock. */
export const stepAt = (k, i) => k * REC + 2 * i;
export const ON = 0x8000, ACCENT = 0x80, ROLL = 0x40, LOCKED = 0x8000;
export const TEMPO = 0x580, TRACK = (i) => 0x581 + i, SCALE = 0x58c, CHAIN = 0x58d;
/** Lengths of a step at 24 ticks a quarter, as the unit's own table (54B8h): counted at 48 it is 12, 6, 16, 8. */
export const TICKS = 48;
export const SCALES = [{ label: 'A (1/16)', ticks: 12 }, { label: 'B (1/32)', ticks: 6 }, { label: 'C (1/8 T)', ticks: 16 }, { label: 'D (1/16 T)', ticks: 8 }];
export const MAX_PITCH = 24, ROLLS = 60, SHUFFLES = 12;
export const hit = (d, k, i) => { const w = word(d, stepAt(k, i)); return { on: !!(w & ON), pitch: w >> 8 & 127, accent: !!(w & ACCENT), roll: !!(w & ROLL) }; };
export const lastOf = (d, i) => (word(d, TRACK(i)) & 63) + 1;
export const setLast = (d, i, n) => setWord(d, TRACK(i), word(d, TRACK(i)) & ~63 & 0xffff | n - 1 & 63);
export const rollOf = (d, i) => word(d, TRACK(i)) >> 6 & 63, shuffleOf = (d, i) => word(d, TRACK(i)) >> 12;
export const scaleOf = (d) => word(d, SCALE) & 3, kitOf = (d) => word(d, SCALE) >> 8;
export const tempoOf = (d) => word(d, TEMPO) / 10;
export const holds = (d) => { for (let k = 0; k < STEPS; k++) for (let i = 0; i < TRACKS; i++) if (d[2 * stepAt(k, i)] & 0x80) return true; return false; };
export function initPattern() {
  const d = new Uint8Array(PATTERN);
  setWord(d, TEMPO, 1200);
  for (let i = 0; i < TRACKS; i++) setWord(d, TRACK(i), 15);
  return d;
}

export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const three = (n) => String(n).padStart(3, '0');
const states = new WeakMap();
/** What the editor has seen of one device, by number: kits and patterns; and the edits kept here. x: the device group or its ctx. */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { kits: new Map(), patterns: new Map(), kept: new Map(), waiting: null, g: null, place: 0 });
  return states.get(key);
}
