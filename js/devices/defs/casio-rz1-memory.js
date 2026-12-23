// The Casio RZ-1's memory as its data dumps carry it. Pure functions for casio-rz1.js. Read from the unit's own code
// and checked by running it (tools/casio/check_rz1.mjs); docs/devices/casio-rz1.md.
//
//   to the unit   F0 44 01 00 7n ff 00 ... F7     n: MIDI channel, ff: 14 send me the rhythm memory, 10 the sample
//                                                 memory, 24 take a rhythm memory, 20 take a sample memory
//   its answer    F0 44 01 00 7n 30 ... F7        taken only while it is stopped on PLAY PTN or PLAY SONG
//   A byte travels as two nibbles, high first. The unit sends 128 bytes for each 7n 31 it gets, and 7n 32 after them;
//   nibbles that arrive meanwhile are ignored, so one whole message can ask for everything (requestMessage).
//
//   rhythm memory, RAM 2000-3DFF
//     2000  bits 0-3 MIDI channel, bit 6 pattern mode (0: song mode), bit 7 NOTE=DIS      2001 song  2002 pattern
//     2003  tempo 40-250     2004-202F unused
//     2030  100 pointers to the patterns and one to their end, low byte first     2100-37FE the patterns, without gaps
//     3800  20 pointers to the songs and one to their end                         3830-3DFF the songs, without gaps
//   A pattern: FF empty, else COMP (its step, an index to DEN), swing in bits 4-7 and the beat's unit (index to DEN) in
//   bits 0-3, beats, bars; then 3 bytes a step: which of each pair plays (bit 7 TOM 1 / TOM 2 ... bit 0 SAMPLE 3 / 4),
//   then 8 x 2 bits, a pair each: 0 nothing, 1 normal, 2 MUTE, 3 ACCENT.
//   A song: the song chained to it (0-19, 40h none), then for each pattern 80h + its number and the steps it is at (0-98).
//   sample memory, RAM A000-DFFF: SAMPLE 1-4, 4096 bytes each, signed; DFFF: bit 7 1 and 2 linked, 6 3 and 4, 5 all four
export const DEN = [2, 4, 6, 8, 12, 16, 24, 32, 48, 96];
export const BEAT_UNITS = [0, 1, 3, 5]; // 2, 4, 8, 16
export const SWING = [50, 54, 58, 63, 67, 71];
export const SWING_COMP = 3; // 1/8
export const PATTERNS = 100, SONGS = 20, MAX_STEPS = 99, WHOLE = 96;
export const RHYTHM_SIZE = 0x1e00, SAMPLE_SIZE = 0x4000, HEAD_SIZE = 0x30;
const PPTR = 0x30, PDATA = 0x100, PEND = 0x17ff, SPTR = 0x1800, SDATA = 0x1830, SEND = 0x1e00, BASE = 0x2000;
export const PATTERN_ROOM = PEND - PDATA, SONG_ROOM = SEND - SDATA;
const HDR = [0xf0, 0x44, 0x01, 0x00];

// ---------------------------------------------------------------- the messages
// Nibbles between two 7n 31. A block is 258 bytes on the wire and the unit needs 294 byte times for it (in the emulator);
// an earlier 7n 31 overruns its send buffer and loses a block.
const FILL = 380;
/** One message that asks for a whole memory ('rhythm' | 'samples') and acknowledges every block. */
export function requestMessage(what, ch) {
  const blocks = (what === 'samples' ? SAMPLE_SIZE : RHYTHM_SIZE) / 128, out = new Uint8Array(8 + blocks * (2 + FILL));
  out.set([...HDR, 0x70 | ch, what === 'samples' ? 0x10 : 0x14, 0]);
  for (let i = 0; i < blocks; i++) out.set([0x70 | ch, 0x31], 7 + i * (2 + FILL));
  out[out.length - 1] = 0xf7;
  return out;
}
/** The shortest message a unit on this channel answers: a memory to take, with nothing in it. It changes nothing. */
export const probeMessage = (ch) => Uint8Array.from([...HDR, 0x70 | ch, 0x24, 0, 0xf7]);
/** A memory as the unit takes it (its size says which). */
export function memoryMessage(data, ch = data.length === RHYTHM_SIZE ? data[0] & 15 : 0) {
  if (data.length !== RHYTHM_SIZE && data.length !== SAMPLE_SIZE) throw new Error('Not a whole RZ-1 memory.');
  const out = new Uint8Array(8 + 2 * data.length);
  out.set([...HDR, 0x70 | ch, data.length === SAMPLE_SIZE ? 0x20 : 0x24, 0]);
  data.forEach((v, i) => { out[7 + 2 * i] = v >> 4; out[8 + 2 * i] = v & 15; });
  out[out.length - 1] = 0xf7;
  return out;
}
/** Any message of the RZ-1's dumps. */
export const isUnit = (raw) => raw?.[0] === 0xf0 && HDR.every((x, i) => raw[i] === x) && (raw[4] & 0xf0) === 0x70;
export const channelOf = (raw) => raw[4] & 15;
export const isAnswer = (raw) => isUnit(raw) && raw[5] === 0x30;
/** The bytes of a dump, as the unit sends it or as it takes it: 7680 (rhythm) or 16384 (samples); null for anything else. */
export function memoryOf(raw) {
  if (!isUnit(raw) || raw[raw.length - 1] !== 0xf7) return null;
  let i = 5;
  if (raw[i] === 0x30) i++; else if ((raw[i] === 0x24 || raw[i] === 0x20) && raw[i + 1] === 0) i += 2; else return null;
  const out = new Uint8Array(SAMPLE_SIZE);
  let n = 0;
  for (; i < raw.length - 1; i++) {
    const v = raw[i];
    if ((v & 0xf0) === 0x70) { if (raw[i + 1] !== 0x31 && raw[i + 1] !== 0x32) return null; i++; continue; }
    if (v > 15 || n >= 2 * SAMPLE_SIZE) return null;
    out[n >> 1] = (out[n >> 1] << 4) | v; n++;
  }
  return n === 2 * RHYTHM_SIZE ? out.slice(0, RHYTHM_SIZE) : n === 2 * SAMPLE_SIZE ? out : null;
}

// ---------------------------------------------------------------- the rhythm memory
const u16 = (d, o) => d[o] | (d[o + 1] << 8);
/** Settings the unit takes (else it clears its whole memory). */
export const headOk = (h) => !(h[0] & 0x30) && h[1] < SONGS && h[2] < PATTERNS && h[3] >= 40 && h[3] <= 250;
/**
 * -> { head (2000-202F), patterns: [bytes | null], songs: [bytes | null] }; throws where the unit would find the memory
 * faulty and clear it, or where it does not add up.
 */
export function parseMemory(d) {
  if (d?.length !== RHYTHM_SIZE) throw new Error('Not a whole RZ-1 rhythm memory.');
  if (!headOk(d)) throw new Error('Damaged RZ-1 memory: its settings are out of range.');
  const cut = (table, count, from, to, what) => Array.from({ length: count }, (_, i) => {
    const a = u16(d, table + 2 * i) - BASE, b = u16(d, table + 2 * i + 2) - BASE;
    if ((!i && a !== from) || b <= a || b > to) throw new Error(`Damaged RZ-1 memory: ${what(i)} has no valid place.`);
    return d.slice(a, b);
  });
  const patterns = cut(PPTR, PATTERNS, PDATA, PEND, (i) => `pattern ${i}`).map((b, i) => {
    if (b.length === 1 && b[0] === 0xff) return null;
    if (b[0] >= DEN.length || b[1] >= 0x60 || !BEAT_UNITS.includes(b[1] & 15) || b[2] > 99 || b[3] > 99 || b.length !== 4 + 3 * stepCount(b)) throw new Error(`Damaged RZ-1 memory: pattern ${i} does not add up.`);
    return b;
  });
  const songs = cut(SPTR, SONGS, SDATA, SEND, (i) => `song ${i + 1}`).map((b) => (b.length === 1 && b[0] & 0x40 ? null : b));
  return { head: d.slice(0, HEAD_SIZE), patterns, songs };
}
export const used = (m) => ({ patterns: m.patterns.reduce((n, b) => n + (b?.length ?? 1), 0), songs: m.songs.reduce((n, b) => n + (b?.length ?? 1), 0) });
export function buildMemory({ head, patterns, songs }) {
  const n = used({ patterns, songs });
  if (n.patterns > PATTERN_ROOM) throw new Error(`Too full: the patterns take ${n.patterns} bytes, the RZ-1 has room for ${PATTERN_ROOM}. Delete one, or use fewer bars or a coarser step.`);
  if (n.songs > SONG_ROOM) throw new Error(`Too full: the songs take ${n.songs} bytes, the RZ-1 has room for ${SONG_ROOM}.`);
  if (!headOk(head)) throw new Error('A setting is out of the RZ-1\'s range.');
  const d = new Uint8Array(RHYTHM_SIZE);
  d.set(head.slice(0, HEAD_SIZE));
  const put = (table, from, list, none) => {
    let at = from;
    for (const [i, b] of [...list, null].entries()) {
      d[table + 2 * i] = (at + BASE) & 0xff; d[table + 2 * i + 1] = (at + BASE) >> 8;
      if (i < list.length) { const x = b ?? [none]; d.set(x, at); at += x.length; }
    }
  };
  put(PPTR, PDATA, patterns, 0xff); put(SPTR, SDATA, songs, 0x40);
  return d;
}
export const startMemory = () => ({ head: Uint8Array.from({ length: HEAD_SIZE }, (_, i) => (i === 0 ? 0x40 : i === 3 ? 120 : 0)), patterns: Array(PATTERNS).fill(null), songs: Array(SONGS).fill(null) });

// ---------------------------------------------------------------- patterns
/** Steps in a bar; the unit takes whole numbers up to 99. */
export const barSteps = (comp, beats, unit) => (DEN[comp] * beats) / DEN[unit];
export const compFits = (comp, beats, unit) => { const n = barSteps(comp, beats, unit); return Number.isInteger(n) && n >= 1 && n <= 99; };
const stepCount = (b) => barSteps(b[0], b[2], b[1] & 15) * b[3];
/** -> { comp, swing (0-5), unit, beats, bars, hits: [{ step, sound (0-15), level (1-3) }] } */
export function decodePattern(b) {
  const hits = [], n = stepCount(b);
  for (let s = 0; s < n; s++) {
    const o = 4 + 3 * s;
    for (let p = 0; p < 8; p++) { const level = (b[o + 1 + (p >> 2)] >> (6 - 2 * (p & 3))) & 3; if (level) hits.push({ step: s, sound: 2 * p + ((b[o] >> (7 - p)) & 1), level }); }
  }
  return { comp: b[0], swing: b[1] >> 4, unit: b[1] & 15, beats: b[2], bars: b[3], hits };
}
/** Of two sounds of a pair on one step the later in the list stays, as on the unit. */
export function encodePattern({ comp, swing = 0, unit, beats, bars, hits }) {
  if (!compFits(comp, beats, unit) || !(bars >= 1 && bars <= 99)) throw new Error('The RZ-1 has no pattern of this length and step.');
  const n = barSteps(comp, beats, unit) * bars, b = new Uint8Array(4 + 3 * n);
  b.set([comp, ((comp === SWING_COMP ? swing : 0) << 4) | unit, beats, bars]);
  for (const { step, sound, level } of hits) {
    if (step < 0 || step >= n) continue;
    const o = 4 + 3 * step, p = sound >> 1, q = o + 1 + (p >> 2), s = 6 - 2 * (p & 3);
    b[o] = (b[o] & ~(0x80 >> p)) | (sound & 1 ? 0x80 >> p : 0);
    b[q] = (b[q] & ~(3 << s)) | (level << s);
  }
  return b;
}
/** The tick (24 a quarter note) a step plays at: every second 1/8 comes later with swing. */
export const stepTick = (comp, swing, step) => step * (WHOLE / DEN[comp]) + (comp === SWING_COMP && step & 1 ? swing : 0);

// ---------------------------------------------------------------- songs
/** -> { chain (0-19, or -1), steps: [pattern] }. The unit stops at the first step without a pattern. */
export function decodeSong(b) {
  const at = new Map(); let pattern = -1;
  for (const v of b.slice(1)) { if (v & 0x80) pattern = v & 0x7f; else if (!at.has(v)) at.set(v, pattern); }
  const steps = []; while (at.has(steps.length)) steps.push(at.get(steps.length));
  return { chain: b[0] & 0x40 ? -1 : b[0] & 0x1f, steps };
}
export function encodeSong({ chain = -1, steps }) {
  if (steps.length > MAX_STEPS) throw new Error('A song has at most 99 steps.');
  const out = [chain < 0 ? 0x40 : chain];
  for (const p of new Set(steps)) { out.push(0x80 | p); steps.forEach((q, i) => { if (q === p) out.push(i); }); }
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------- samples
export const SAMPLE_BYTES = 4096;
export const linkOf = (d) => d[SAMPLE_SIZE - 1];
export const samplesOk = (d) => d?.length === SAMPLE_SIZE && !(linkOf(d) & 0x1f);
