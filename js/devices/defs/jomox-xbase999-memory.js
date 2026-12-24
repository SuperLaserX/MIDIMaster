// The memory and messages of the JoMoX XBase 999 (OS 1.45) and XBase 888 (OS 1.13): one design, two sound sets. From their
// OS (PIC17C7xx), checked against it in an emulator (tools/jomox/xbase999.mjs, tests/jomox-xbase999-emu.test.js);
// docs/devices/jomox-xbase999.md. No DOM and no state of a device here but the editor's copy at the end.
//
// The unit has four banks of battery memory, 16 bits wide. A dump is one bank from address 8020 on, 32 736 words: 16
// patterns, and in bank 1 also the 256 kits and the settings (the other banks have room there that nothing uses). Songs
// are outside of it. Here a word is two bytes, the low one first.
export const BANKS = 4, BANK = 16, PATTERNS = BANKS * BANK, KITS = 256, STEPS = 16;
export const REC = 98; // 49 words: a kit, and a step of a pattern
export const PATTERN = STEPS * REC, BANK_SIZE = 0x7fe0 * 2;
const place = (address) => (address - 0x8020) * 2;
export const PATTERN_AREA = place(0xc000), SETTINGS = place(0xfff0), SETTINGS_SIZE = 30;
export const L = (word) => word * 2, H = (word) => word * 2 + 1; // a word's two bytes
const u8 = (x) => Uint8Array.from(x);
export const three = (v) => String(v).padStart(3, '0');

// ------------------------------------------------------------------ the messages. product: 59 the 999, 38 the 888
const MAKER = 0x31;
export const isOurs = (raw, product) => raw?.[0] === 0xf0 && raw[1] === MAKER && raw[3] === product;
/** A bank: F0 31 4x <product> <channel>; not the OS (channel byte 1x) and not samples (2x). */
export const isBank = (raw, product) => isOurs(raw, product) && (raw[2] & 0x40) !== 0 && (raw[4] & 0x30) === 0;
export const isDump = (raw, product) => isBank(raw, product) && raw.length === BANK_SIZE * 2 + 6;
/** Which bank a dump says it is (0-3). */
export const bankIn = (raw) => (raw[2] < 0x60 ? raw[2] & 3 : 0);
/** The bank in a dump: each byte came as its top bit and its seven others. */
export function bankOf(raw) {
  const d = new Uint8Array(BANK_SIZE);
  for (let i = 0; i < BANK_SIZE; i++) d[i] = (raw[5 + 2 * i] & 1) << 7 | (raw[6 + 2 * i] & 127);
  return d;
}
export function dumpOf(d, product, bank = 0, channel = 0) {
  const out = new Uint8Array(BANK_SIZE * 2 + 6);
  out.set([0xf0, MAKER, 0x40 | bank, product, channel & 15]);
  for (let i = 0; i < BANK_SIZE; i++) { out[5 + 2 * i] = d[i] >> 7; out[6 + 2 * i] = d[i] & 127; }
  out[out.length - 1] = 0xf7;
  return out;
}
/** "Send your bank". The manual leaves the channel byte out; the OS waits for it. */
export const request = (product, channel = 0) => [0xf0, MAKER, 0x0e, product, channel & 15, 0xf7];
export const isRequest = (raw, product) => isOurs(raw, product) && raw[2] === 0x0e;
/** Program changes: controller 32 up to 7 chooses kits, 128 a bank; from 8 on patterns. */
export const selectKit = (i, channel = 0) => [[0xb0 | channel & 15, 32, i >> 7], [0xc0 | channel & 15, i & 127]];
export const selectPattern = (n, channel = 0) => [[0xb0 | channel & 15, 32, 8], [0xc0 | channel & 15, n & 63]];

// ------------------------------------------------------------------ what is where
export const AREAS = {
  kits: { count: KITS, size: REC, bank: () => 0, at: (i) => i * REC, name: (i) => three(i), word: 'Kit' },
  patterns: { count: PATTERNS, size: PATTERN, bank: (i) => i >> 4, at: (i) => PATTERN_AREA + (i & 15) * PATTERN, name: (i) => three(i + 1), word: 'Pattern' },
};
const WHAT = Object.keys(AREAS);
/** One kit or pattern out of the bank that holds it. */
export const partFrom = (bank, what, i) => bank.slice(AREAS[what].at(i), AREAS[what].at(i) + AREAS[what].size);
export const settingsOf = (bank) => bank.slice(SETTINGS, SETTINGS + SETTINGS_SIZE);
export const tempoIn = (settings) => settings[H(2)] + 38;

// ------------------------------------------------------------------ names: 8 characters, the high byte of a word first
const nameByte = (i) => (i & 1 ? L : H)(0x2b + (i >> 1));
export const nameOf = (d) => Array.from({ length: 8 }, (_, i) => d[nameByte(i)]).map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, text) {
  if (String(text).trimEnd() === nameOf(d)) return d;
  const t = String(text).padEnd(8);
  for (let i = 0; i < 8; i++) { const c = t.charCodeAt(i); d[nameByte(i)] = c >= 32 && c < 127 ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ a pattern's step beside its sounds
// The instruments' bits in the trigger, edit mark and accent words; the two hi-hats share one shuffle.
export const DRUMS = ['kick', 'snare', 'lotom', 'hitom', 'ch', 'oh', 'clap', 'rim', 'crash', 'ride', 'filter'];
export const S = { hits: [0x2b, 0x2e], marks: [0x2c, 0x2f], accents: [0x2d, 0x30], notes: [9, 11, 18, 22] };
/** Shuffle: four bits for each instrument. [byte, shift] in a step. */
export const SHIFT = { kick: [L(0x23), 0], snare: [L(0x23), 4], lotom: [H(0x23), 0], hitom: [H(0x23), 4], ch: [L(0x24), 0], clap: [L(0x24), 4], rim: [H(0x24), 0], crash: [H(0x24), 4], ride: [L(0x25), 0] };
/** The pattern's own settings: byte offsets, in its first steps. */
export const P = { last: H(0x25), flags: L(0x2a), scale: H(0x2a), tracks: [REC + L(0x2a), REC + H(0x2a), 2 * REC + L(0x2a), 2 * REC + H(0x2a)] };
export const FLAG = { alt: 1, partB: 0x40 }; // bits 5 and 7 are the unit's own, of the moment
export const TICKS = 48; // a quarter note; a tick is 1/192 of a bar
/** The scales, as on the SCALE lamps: ticks a step, and how far the unit plays a shuffled step (its menu always offers -6 to 5). */
export const SCALES = [{ label: 'A 16th', ticks: 12 }, { label: 'B 32nd', ticks: 6 }, { label: 'C 8th triplets', ticks: 16 }, { label: 'D 16th triplets', ticks: 8 }];
export const scaleOf = (d) => d[P.scale] & 3;
export const lastOf = (d) => Math.max(1, Math.min(STEPS, d[P.last] || STEPS));
export const isAlt = (d) => !!(d[P.flags] & FLAG.alt);
export const shuffleRange = (d) => { const half = SCALES[scaleOf(d)].ticks >> 1; return { min: -Math.min(6, half), max: Math.min(5, half - 1) }; };
const bitOf = (at, word, n) => [at + (n < 8 ? L(word) : H(word)), 1 << (n & 7)];
/** Whether instrument `n` of DRUMS is set in one of the words S names, in step `k` of part 0 (A) or 1 (B). */
export const isOn = (d, what, part, k, n) => { const [at, bit] = bitOf(k * REC, S[what][part], n); return !!(d[at] & bit); };
export function setOn(d, what, part, k, n, on) { const [at, bit] = bitOf(k * REC, S[what][part], n); d[at] = on ? d[at] | bit : d[at] & ~bit; }

// ------------------------------------------------------------------ start contents of our own
/** word -> [low, high]; 64 is the middle of a 0-127 value kept as a byte. */
const KIT0 = {
  0: [128, 100], 1: [40, 110], 2: [0, 0], 3: [0, 0x7c], 4: [0, 220], // Kick
  5: [110, 140], 6: [130, 2], 7: [130, 210], // Snare
  8: [90, 34], 9: [210, 0], 10: [140, 30], 11: [210, 0], // toms
  12: [128, 0], 13: [70, 20], 14: [0, 160], 15: [30, 0], 16: [0, 190], 17: [255, 0], 18: [0, 0], // HiHat
  19: [128, 0], 20: [120, 20], 21: [0, 0], 22: [200, 0], 23: [128, 0], 24: [90, 10], 25: [0, 0], 26: [200, 0], // Clap, Rims
  27: [128, 0], 28: [220, 20], 29: [0, 0], 30: [180, 0], 31: [128, 0], 32: [220, 20], 33: [0, 0], 34: [180, 0], // Crash, Ride
  35: [0, 128], 36: [0, 128], 37: [0, 0], // LFOs
};
const OWN = {
  999: { 38: [255, 255], 39: [0, 0], 40: [0, 0], 41: [255, 160], 42: [1, 0] }, // the filter: open, stereo, nothing plugged in
  888: { 38: [60, 0], 39: [40, 40], 40: [0, 0] }, // Pitch Env, Metal Noise
};
export function initKit(unit) {
  const d = new Uint8Array(REC);
  for (const [w, [lo, hi]] of Object.entries({ ...KIT0, ...OWN[unit] })) { d[L(+w)] = lo; d[H(+w)] = hi; }
  return setName(d, 'Init');
}
/** The words of a kit that a step holds too, each as itself (words 35-37 and 42 are the step's own). */
const SOUND_WORDS = (unit) => [...Array.from({ length: 35 }, (_, w) => w), ...(unit === 999 ? [38, 39, 40, 41] : [38, 39, 40])];
const NOTE_BYTES = S.notes.map(H);
/** Two bits of Midi Track 3's note are the step's HiHat Source as well: the OS reads both from this byte. */
export const SOURCE = { at: H(0x12), mask: 0x18 };
/** The sounds of a kit into step `k`; what it plays stays, so Source only comes along where Midi Track 3 has no note. */
export function kitIntoStep(d, k, kit, unit) {
  const o = k * REC + SOURCE.at;
  if (!(d[o] & 0x80)) d[o] = kit[SOURCE.at] & SOURCE.mask;
  for (const w of SOUND_WORDS(unit)) for (const at of [L(w), H(w)]) if (!NOTE_BYTES.includes(at)) d[k * REC + at] = kit[at];
  return d;
}
export function initPattern(unit) {
  const d = new Uint8Array(PATTERN), kit = initKit(unit);
  for (let k = 0; k < STEPS; k++) kitIntoStep(d, k, kit, unit);
  d[P.last] = STEPS;
  P.tracks.forEach((at, t) => { d[at] = t; });
  return d;
}
/** L(2): the mode, one bit each; H(3): the screen. The 999's sequencer stands still when no mode is set. */
export const initSettings = () => { const d = new Uint8Array(SETTINGS_SIZE); d[H(2)] = 82; d[L(2)] = 0xf9; d[H(3)] = 0xc9; d.fill(255, L(4), L(9)); d.fill(128, L(9), L(13)); return d; };
export function initBank(unit, bank = 0) {
  const d = new Uint8Array(BANK_SIZE), p = initPattern(unit), kit = initKit(unit);
  for (let i = 0; i < BANK; i++) d.set(p, PATTERN_AREA + i * PATTERN);
  if (!bank) { for (let i = 0; i < KITS; i++) d.set(kit, i * REC); d.set(initSettings(), SETTINGS); }
  return d;
}

// ------------------------------------------------------------------ all four banks in one, without what nothing uses
export const MEMORY = KITS * REC + PATTERNS * PATTERN + SETTINGS_SIZE;
const PATTERNS_AT = KITS * REC, SETTINGS_AT = PATTERNS_AT + PATTERNS * PATTERN;
export const memoryAt = { kits: (i) => i * REC, patterns: (i) => PATTERNS_AT + i * PATTERN };
export const fromMemory = (m, what, i) => m.slice(memoryAt[what](i), memoryAt[what](i) + AREAS[what].size);
/** banks: four banks, null where one is not known. */
export function memoryOf(banks, unit) {
  const m = new Uint8Array(MEMORY), all = banks.map((b, i) => b ?? initBank(unit, i));
  m.set(all[0].subarray(0, KITS * REC));
  all.forEach((b, i) => m.set(b.subarray(PATTERN_AREA, PATTERN_AREA + BANK * PATTERN), PATTERNS_AT + i * BANK * PATTERN));
  m.set(settingsOf(all[0]), SETTINGS_AT);
  return m;
}
/** Bank `i` of a memory over `base` (a bank read, or an empty one): the kits and patterns; with `settings` those too. */
export function bankFrom(m, i, base = new Uint8Array(BANK_SIZE), settings = false) {
  const d = u8(base);
  d.set(m.subarray(PATTERNS_AT + i * BANK * PATTERN, PATTERNS_AT + (i + 1) * BANK * PATTERN), PATTERN_AREA);
  if (!i) { d.set(m.subarray(0, KITS * REC)); if (settings) d.set(m.subarray(SETTINGS_AT, SETTINGS_AT + SETTINGS_SIZE), SETTINGS); }
  return d;
}
export const initMemory = (unit) => memoryOf([null, null, null, null], unit);

// ------------------------------------------------------------------ the editor's copy, a state per open device
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { banks: [null, null, null, null], at: 0, before: [null, null, null, null], kits: new Map(), patterns: new Map(), place: { patterns: 0 }, waiting: null });
  return states.get(key);
}
const copyOf = (st, what, i) => st.banks[AREAS[what].bank(i)];
export const isKnown = (st, what, i) => !!copyOf(st, what, i) || st[what].has(i);
export const itemAt = (st, what, i, unit) => { const b = copyOf(st, what, i); return st[what].get(i) ?? (b ? partFrom(b, what, i) : what === 'kits' ? initKit(unit) : initPattern(unit)); };
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, what, i, bytes) {
  const b = copyOf(st, what, i);
  if (b && same(partFrom(b, what, i), bytes)) st[what].delete(i); else st[what].set(i, u8(bytes));
}
/** The banks that changes are kept for. */
export const changedBanks = (st) => [...new Set(WHAT.flatMap((what) => [...st[what].keys()].map(AREAS[what].bank)))].sort();
/** Bank `n` as it is in `base` with its changes on top. */
export function merged(st, n, base) {
  const d = u8(base);
  for (const what of WHAT) for (const [i, b] of st[what]) if (AREAS[what].bank(i) === n) d.set(b, AREAS[what].at(i));
  return d;
}
export const clearEdits = (st, n) => { for (const what of WHAT) for (const i of [...st[what].keys()]) if (AREAS[what].bank(i) === n) st[what].delete(i); };
/** After a read: edits that say the same as the unit are none. */
export const settle = (st) => { for (const what of WHAT) for (const [i, b] of [...st[what]]) keep(st, what, i, b); };
/** A pattern without what the unit keeps there for the moment: the steps in edit mode, two flags. */
function plain(what, d) {
  if (what !== 'patterns') return d;
  for (let o = 0; o < PATTERN; o += REC) for (const w of S.marks) d[o + L(w)] = d[o + H(w)] = 0;
  d[P.flags] &= FLAG.alt | FLAG.partB;
  return d;
}
/** What two copies of bank `n` differ in, as the unit's own numbers. */
export function differences(n, a, b) {
  const out = [];
  for (const what of WHAT) for (let i = 0; i < AREAS[what].count; i++) {
    if (AREAS[what].bank(i) === n && !same(plain(what, partFrom(a, what, i)), plain(what, partFrom(b, what, i)))) out.push(`${AREAS[what].word} ${AREAS[what].name(i)}`);
  }
  return out;
}
export function pendingItems(st, detail) {
  return WHAT.flatMap((what) => [...st[what]].sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ key: `${what}:${i}`, label: `${AREAS[what].word} ${AREAS[what].name(i)}`, detail: detail(what, b), undo: () => st[what].delete(i) })));
}
