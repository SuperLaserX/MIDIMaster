// Twisted Electrons hapiNES L: its memory (16 patterns of four parts, 67 settings) and the messages of its USB serial port.
// From the unit's own program R10 (docs/devices/twisted-electrons-hapines.md); tests/twisted-electrons-hapines-emu.test.js runs it.
export const VENDOR = 0x16d0, PRODUCT = 0x0cb5, NAME = 'hapiNES L';
export const PATTERNS = 16, PARTS = 4, STEPS = 16, BLOCK = 32, PATTERN_SIZE = PARTS * BLOCK, SETTINGS = 0x43, SETTINGS_SIZE = 34, MEMORY = 2560, SETTINGS_AT = 0x800;
export const PART_NAMES = ['Triangle', 'Square 1', 'Square 2', 'Drums'], upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const DRUMS = 60, DRUM = 3; // (the drums' note and octave are one number)

// ---------------------------------------------------------------- the frames: "HNL", command, number, length (2), data, sum
export const CMD = { status: 1, dump: 2, step: 3, block: 4, setting: 5, save: 6, pattern: 7, now: 8 };
const LENGTH = { 1: 0, 2: 0, 3: 9, 4: 34, 5: 2, 6: 0, 7: 1, 8: 0 }, ANSWER = { 0x81: 15, 0x82: MEMORY, 0x83: 0, 0x84: 0, 0x85: 0, 0x86: 0, 0x87: 0, 0x88: 8, 0x7f: 2 };
const sum = (b, from, to) => { let s = 0; for (let i = from; i < to; i++) s += b[i]; return s & 255; };
export function frame(cmd, seq, data = []) { const b = [0x48, 0x4e, 0x4c, cmd, seq & 255, data.length & 255, data.length >> 8, ...data]; b.push(sum(b, 3, b.length)); return Uint8Array.from(b); }
/** Why a frame may not go out, or ''. Only the eight messages of the program R10, each with its length and its limits. */
export function refused(b) {
  if (b[0] !== 0x48 || b[1] !== 0x4e || b[2] !== 0x4c || b.length !== 8 + (b[5] | b[6] << 8) || b.at(-1) !== sum(b, 3, b.length - 1)) return 'not a message of the unit';
  const c = b[3], d = b.subarray(7, -1); if (LENGTH[c] !== d.length) return 'not a message the editor knows';
  if (((c === CMD.step || c === CMD.block) && (d[0] >= PATTERNS || d[1] >= PARTS)) || (c === CMD.step && (d[2] >= STEPS || d[3] > 11 || d[4] > 4 || d[7] > 3)) || (c === CMD.pattern && d[0] >= PATTERNS) || (c === CMD.setting && (d[0] >= SETTINGS || d[1] > 15))) return 'a value past the limits of the unit';
  return '';
}
export const FAILED = { 1: 'wrong length', 2: 'wrong sum', 3: 'a value past its limits', 4: 'unknown message' };

/** Frames out of the bytes that come: hear({ cmd, seq, data }) for each good one, bad(text) for a broken one. */
export class Frames {
  constructor(hear, bad = () => {}) { this.hear = hear; this.bad = bad; this.clear(); }
  clear() { this.buf = []; }
  feed(bytes) {
    for (const v of bytes) this.buf.push(v);
    let at = 0; const b = this.buf, skip = () => { at++; while (at < b.length && b[at] !== 0x48) at++; };
    for (;;) {
      if (at < b.length && b[at] !== 0x48) skip();
      const n = b.length - at; if (n < 1) break;
      if ((n > 1 && b[at + 1] !== 0x4e) || (n > 2 && b[at + 2] !== 0x4c)) { skip(); continue; }
      if (n < 7) break;
      const cmd = b[at + 3], size = b[at + 5] | b[at + 6] << 8; if (ANSWER[cmd] !== size) { this.bad('a broken answer'); skip(); continue; }
      if (n < size + 8) break;
      const end = at + 7 + size; if (sum(b, at + 3, end) !== b[end]) { this.bad('an answer with a wrong sum'); skip(); continue; }
      const seq = b[at + 4], data = Uint8Array.from(b.slice(at + 7, end)); at = end + 1; this.hear({ cmd, seq, data });
    }
    this.buf = b.slice(at);
  }
}
export function readStatus(d) { return { protocol: d[0], firmware: d[1], size: d[2] | d[3] << 8, parts: d[4], patterns: d[5], steps: d[6], pattern: d[7], part: d[8], step: d[9], stepTime: d[10] | d[11] << 8, chain: d[12] + 1, playing: !!d[13], unsaved: !!d[14] }; }
export function readNow(d) { return { pattern: d[0], step: d[1], part: d[2], selected: d[3], playing: !!d[4], position: d[5], unsaved: !!d[7] }; }

// ---------------------------------------------------------------- a pattern: 128 bytes, then the number of its place
export const PLACE = PATTERN_SIZE, OBJECT_SIZE = PATTERN_SIZE + 1;
const at = (part, step) => part * BLOCK + step;
export const readStep = (d, part, i, o = 0) => {
  const a = d[o + at(part, i)], b = d[o + at(part, i) + STEPS], note = a >> 4, octave = b >> 5;
  return { note: note < 12 ? note : 0, octave: octave < 5 ? octave : 2, slide: part < DRUM ? a >> 3 & 1 : 0, rest: a >> 2 & 1, end: part ? 0 : a & 1, repeat: b & 0x0c ? 0 : b & 3 };
};
export function writeStep(d, part, i, s) { d[at(part, i)] = s.note << 4 | (s.slide ? 8 : 0) | (s.rest ? 4 : 0) | (s.end && !part ? 1 : 0); d[at(part, i) + STEPS] = s.octave << 5 | s.repeat; }
/** The steps as the unit plays them: values it has no use for are what it takes in their place. */
export function clean(d) { const out = Uint8Array.from(d); for (const p of upTo(PARTS)) for (const i of upTo(STEPS)) writeStep(out, p, i, readStep(d, p, i)); return out; }
export const lengthOf = (d) => { for (let i = 2; i < STEPS; i++) if (d[i] & 1) return i; return STEPS; };
/** (the mark stands on the first step that is not played; on the first two steps the unit does not look at it) */
export function setLength(d, n) { for (let i = 0; i < STEPS; i++) d[i] &= ~1; if (n < STEPS) d[Math.max(2, n)] |= 1; }
export function initPattern(place = 0) { const d = new Uint8Array(OBJECT_SIZE); for (const p of upTo(PARTS)) for (const i of upTo(STEPS)) writeStep(d, p, i, { note: 0, octave: p === DRUM ? 0 : 1, slide: 0, rest: 1, end: 0, repeat: 0 }); d[PLACE] = place; return d; }
export const patternOf = (memory, n) => { const d = new Uint8Array(OBJECT_SIZE); for (const p of upTo(PARTS)) d.set(memory.subarray(p * 512 + n * BLOCK, p * 512 + n * BLOCK + BLOCK), p * BLOCK); d[PLACE] = n; return d; };
export const blockAt = (n, part) => part * 512 + n * BLOCK;
/** What command 3 says of a step. */
export const stepData = (n, part, i, s) => [n, part, i, s.note, s.octave, s.rest, s.slide, s.repeat, s.end];

// ---------------------------------------------------------------- the settings: 67 numbers of 4 bits
export const SET = {
  parts: 1, arp1Type: 2, arp1Time: 3, arp2Time: 4, clockOut: 5, arp2Type: 6, transposeLast: 8, transpose: 9, chainLast: 0x19, chain: 0x1a, timeHigh: 0x2a, preview: 0x2b, timeLow: 0x2c,
  arp2: 0x2d, vibrato1: 0x2e, vibrato2: 0x2f, depth1: 0x30, depth2: 0x31, arp1: 0x32, decayDrums: 0x36, width1: 0x37, width2: 0x38, decayTriangle: 0x39, decay1: 0x3a, decay2: 0x3b, clockRate: 0x3c, midiRate: 0x3d, channel: 0x3e, channelsSet: 0x42,
};
/** Settings the program R10 writes when it starts empty and never reads, and the mark that the channels are set. */
export const UNUSED = [0, 7, 0x33, 0x34, 0x35], USED = upTo(SETTINGS).filter((i) => !UNUSED.includes(i) && i !== SET.channelsSet);
export const setting = (d, i) => (d[i >> 1] >> (i & 1 ? 4 : 0)) & 15;
export function putSetting(d, i, v) { d[i >> 1] = i & 1 ? (d[i >> 1] & 15) | v << 4 : (d[i >> 1] & 0xf0) | (v & 15); }
const FIRST = { [SET.parts]: 15, [SET.arp1Time]: 4, [SET.arp2Time]: 4, [SET.preview]: 1, [SET.timeHigh]: 100 >> 4, [SET.timeLow]: 100 & 15, [SET.depth1]: 12, [SET.depth2]: 12, 0x33: 8, 0x34: 8, 0x35: 8, [SET.decayDrums]: 8, [SET.width1]: 4, [SET.width2]: 4, [SET.decayTriangle]: 8, [SET.decay1]: 8, [SET.decay2]: 8, 0x3f: 1, 0x40: 2, 0x41: 9, [SET.channelsSet]: 1 };
export function initSettings() { const d = new Uint8Array(SETTINGS_SIZE); for (const [i, v] of Object.entries(FIRST)) putSetting(d, Number(i), v); return d; }
export const settingsOf = (memory) => cleanSettings(memory.slice(SETTINGS_AT, SETTINGS_AT + SETTINGS_SIZE));
/** The settings as the unit takes them when it starts (an empty memory holds 15 everywhere). */
export function cleanSettings(raw) {
  const d = Uint8Array.from(raw), fix = (i, ok, v) => { if (!ok(setting(d, i))) putSetting(d, i, v); };
  for (const i of upTo(16)) fix(SET.transpose + i, (v) => v < 13, 0);
  for (const i of [SET.preview, SET.arp1, SET.arp2, SET.vibrato1, SET.vibrato2]) fix(i, (v) => v < 2, 1);
  for (const i of [SET.depth1, SET.depth2]) fix(i, (v) => v > 0, 3);
  fix(SET.decayDrums, (v) => v > 0, 14); for (const i of [SET.clockRate, SET.midiRate]) fix(i, (v) => v < 2, 0); fix(SET.clockOut, (v) => v === 0 || v === 14, 0);
  return d;
}
export const stepTime = (d) => setting(d, SET.timeHigh) << 4 | setting(d, SET.timeLow);
/** The unit counts steps in 1/512 s; four steps are a beat. */
export const beats = (t) => 7680 / Math.max(1, t);

// ---------------------------------------------------------------- files: "HAPINES1", then records: kind (1 pattern, 2 settings), place, data
const MAGIC = [...'HAPINES1'].map((c) => c.charCodeAt(0)), KIND = { pattern: 1, settings: 2 }, SIZE = { 1: PATTERN_SIZE, 2: SETTINGS_SIZE };
/** x: { patterns: [129 bytes, with their places], settings: 34 bytes or null } */
export function pack({ patterns = [], settings = null }) { return Uint8Array.from([...MAGIC, ...patterns.flatMap((d) => [KIND.pattern, d[PLACE], ...d.subarray(0, PATTERN_SIZE)]), ...(settings ? [KIND.settings, 0, ...settings] : [])]); }
export function unpack(b) {
  if (!MAGIC.every((x, i) => b[i] === x)) return null; const out = { patterns: [], settings: null };
  for (let i = MAGIC.length; i < b.length;) {
    const n = SIZE[b[i]], d = b.slice(i + 2, i + 2 + n); if (!n || d.length !== n || b[i + 1] >= PATTERNS) throw new Error('This file is damaged.');
    if (b[i] === KIND.pattern) out.patterns.push(Uint8Array.from([...clean(d), b[i + 1]])); else out.settings = cleanSettings(d); i += 2 + n;
  }
  return out;
}
export const ofMemory = (m) => ({ patterns: upTo(PATTERNS).map((n) => Uint8Array.from([...clean(patternOf(m, n).subarray(0, PATTERN_SIZE)), n])), settings: settingsOf(m) });
