// Roland DDR-30 (1985): its messages and data, from the MIDI Implementation of its owner's manual alone (docs/devices/roland-ddr30.md).
//   PGR 34H  reads or stores one drum sound or drum set      F0 41 34 ch 22 lv gr 00 number (1 read, 2 store) F7
//   APR 35H  all of one: 16 bytes of a sound, 6 of a set     F0 41 35 ch 22 lv gr data F7
//   IPR 36H  single settings                                 F0 41 36 ch 22 lv gr (setting value)... F7
//   DAT 42H  a block of the whole memory (a handshake)       F0 41 42 ch 22 block data sum F7
// lv 20H: a drum sound, gr 1-6 its voice. lv 30H: a drum set, gr 0. ch is the MIDI channel.
import { paramIO } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i), VOICES = 6, SOUNDS = 8, SETS = 32, SOUND = 16, KIT = VOICES + VOICES * SOUND, ONE = 1 + SOUND;
export const SHORT = ['BD', 'SD', 'TM1', 'TM2', 'TM3', 'TM4'], NAMES = ['Bass drum', 'Snare drum', 'Tom 1', 'Tom 2', 'Tom 3', 'Tom 4'], NOTES = [36, 38, 43, 42, 41, 40]; // the notes it has at first (manual, p. 31)
export const soundNo = (v, n) => `${SHORT[v]}-${n + 1}`, setNo = (n) => `${(n >> 3) + 1}${(n & 7) + 1}`, soundAt = (v) => VOICES + v * SOUND;
const LEVEL = [0x20, 0x30], op = { pgr: 0x34, apr: 0x35, ipr: 0x36, dat: 0x42 };
const head = (code, ch, set, gr) => [0xf0, 0x41, code, ch & 15, 0x22, LEVEL[set ? 1 : 0], gr];
const program = (what) => (ch, v, n) => [...head(op.pgr, ch, v === null, v === null ? 0 : v + 1), 0, n, what, 0xf7];
/** v: the voice, null for a drum set. */
export const ask = program(1), store = program(2);
export const all = (ch, v, data) => [...head(op.apr, ch, v === null, v === null ? 0 : v + 1), ...data, 0xf7];
export const change = (ch, v, ...pairs) => [...head(op.ipr, ch, v === null, v === null ? 0 : v + 1), ...pairs, 0xf7];

// ---------------------------------------------------------------- the settings: [key, label, group, byte, lowest shown, highest shown, help]
export const G = { voice: 'Voice', pitch: 'Pitch', eq: 'Equalizer', gate: 'Gate' };
const LIST = [
  ['source', 'Source number', G.voice, 0, 1, 4, 'One of the four sampled sounds of this drum voice'], ['level', 'Level', G.voice, 1, 0, 99], ['decay', 'Envelope decay', G.voice, 2, 1, 99],
  ['attack', 'Attack', G.voice, 3, 0, 99, 'How strong the attack gets. Soft hits have none.'], ['attackDecay', 'Attack decay', G.voice, 4, 1, 99],
  ['pitch', 'Pitch', G.pitch, 10, -24, 24], ['bend', 'Bend depth', G.pitch, 11, 0, 99], ['bendDecay', 'Bend decay', G.pitch, 12, 1, 99], ['sens', 'Dynamics sensitivity', G.pitch, 13, 0, 99],
  ['treble', 'Treble', G.eq, 14, -6, 6], ['bass', 'Bass', G.eq, 15, -6, 6],
  ['gate1', 'Gate level 1', G.gate, 5, 0, 99, 'Gate 1 works on hard hits only. 0: off'], ['gateTime', 'Gate time', G.gate, 6, 0, 99, 'How long gate 1 holds the sound'], ['release1', 'Gate release 1', G.gate, 7, 1, 99],
  ['gate2', 'Gate level 2', G.gate, 8, 0, 99, 'Gate 2 works on every hit. 0: off'], ['release2', 'Gate release 2', G.gate, 9, 1, 99],
];
const sign = (v) => `${v > 0 ? '+' : ''}${v}`;
/** The 16 settings of a sound whose bytes start at `at`. Pitch runs backwards: byte 0 is +24, 48 is -24. */
export const settings = (at, prefix = '', more = {}) => LIST.map(([key, label, group, k, lo, hi, help]) => ({
  key: prefix + key, label, group, offset: at + k, min: lo, max: hi, ...(help ? { help } : {}), ...(lo < 0 ? { format: sign, bipolar: true } : {}), ...(key === 'source' ? { options: upTo(4).map((i) => [i + 1, String(i + 1)]) } : {}),
  get: key === 'pitch' ? (d) => 24 - d[at + k] : (d) => d[at + k] + lo, set: key === 'pitch' ? (d, v) => { d[at + k] = 24 - v; } : (d, v) => { d[at + k] = v - lo; }, ...more,
}));
const TOP = Uint8Array.from({ length: SOUND }, (_, k) => { const [, , , , lo, hi] = LIST.find((x) => x[3] === k); return hi - lo; });
export const tidy = (data) => Uint8Array.from({ length: SOUND }, (_, k) => Math.min(TOP[k], data[k] ?? 0));
/** A plain start of our own, for each voice. */
export function firstSound(v) {
  const d = new Uint8Array(ONE), io = paramIO(settings(1)); d[0] = v;
  for (const [k, x] of Object.entries({ source: 1, level: 80, decay: 60, attack: 50, attackDecay: 20, pitch: [0, 0, 8, 4, 0, -4][v], bend: 0, bendDecay: 30, sens: 60, treble: 0, bass: 0, gate1: 0, gateTime: 20, release1: 20, gate2: 0, release2: 20 })) io.set(d, k, x);
  return d;
}
export const firstKit = () => Uint8Array.from([...upTo(VOICES).map(() => 0), ...upTo(VOICES).flatMap((v) => [...firstSound(v).subarray(1)])]);
export const soundOf = (kit, v) => kit.slice(soundAt(v), soundAt(v) + SOUND);

// ---------------------------------------------------------------- reading messages
const bytes = (r) => Uint8Array.from(r?.raw ?? r ?? []);
const CODES = { 0x40: 'wants to send its memory', 0x41: 'request for the memory', 0x43: 'taken', 0x45: 'end of the memory', 0x4e: 'error', 0x4f: 'refused' };
export const isOwn = (r) => { const b = bytes(r); return b[0] === 0xf0 && b[1] === 0x41 && b[4] === 0x22 && b[3] < 16 && ((b[2] >= 0x34 && b[2] <= 0x36) || b[2] === op.dat || b[2] in CODES); };
/** {op: 'ask' | 'store', v, n} | {op: 'all', v, data} | {op: 'change', v, pairs} | {op: 'block', k, data} | {op: 'hand', text} | null; v null: a set */
export function parse(r) {
  const b = bytes(r); if (!isOwn(b) || b.at(-1) !== 0xf7 || b.subarray(1, -1).some((x) => x > 127)) return null;
  if (b[2] in CODES) return b.length === 6 ? { op: 'hand', text: CODES[b[2]] } : null;
  if (b[2] === op.dat) { const k = b[5], data = b.slice(6, -2); return k <= VOICES && data.length === (k < VOICES ? SOUNDS * SOUND : SETS * VOICES) && b.subarray(5, -1).reduce((s, x) => s + x, 0) % 128 === 0 ? { op: 'block', k, data } : null; }
  const set = b[5] === LEVEL[1], v = set ? null : b[6] - 1, body = b.slice(7, -1); if ((!set && b[5] !== LEVEL[0]) || (set ? b[6] !== 0 : v < 0 || v >= VOICES)) return null;
  const size = set ? VOICES : SOUND, good = (k, x) => k < size && x <= (set ? SOUNDS - 1 : TOP[k]);
  if (b[2] === op.apr) return body.length === size && (!set || body.every((x, k) => good(k, x))) ? { op: 'all', v, data: set ? body : tidy(body) } : null;
  if (b[2] === op.pgr) return body.length === 3 && !body[0] && body[1] < (set ? SETS : SOUNDS) && (body[2] === 1 || body[2] === 2) ? { op: body[2] === 1 ? 'ask' : 'store', v, n: body[1] } : null;
  const pairs = upTo(body.length >> 1).map((i) => [body[2 * i], body[2 * i + 1]]); return body.length && body.length % 2 === 0 && pairs.every(([k, x]) => good(k, x)) ? { op: 'change', v, pairs } : null;
}

/** What a list of messages holds: sounds and sets with their places, and what they leave in use (null: not told). */
export class Memory {
  constructor() { this.sounds = upTo(VOICES).map(() => Array(SOUNDS).fill(null)); this.sets = Array(SETS).fill(null); this.now = { set: Array(VOICES).fill(null), sounds: Array(VOICES).fill(null) }; this.wait = null; }
  take(r) {
    const x = parse(r); if (!x) return false; const { now } = this, wait = this.wait; this.wait = null;
    if (x.op === 'ask') this.wait = x;
    else if (x.op === 'all') {
      if (x.v === null) now.set = [...x.data]; else now.sounds[x.v] = x.data;
      if (wait && wait.v === x.v) { if (x.v === null) this.sets[wait.n] = x.data; else { this.sounds[x.v][wait.n] = x.data; now.set[x.v] = wait.n; } }
    } else if (x.op === 'change') { for (const [k, y] of x.pairs) if (x.v === null) now.set[k] = y; else if (now.sounds[x.v]) { now.sounds[x.v] = now.sounds[x.v].slice(); now.sounds[x.v][k] = y; } } else if (x.op === 'store') {
      if (x.v === null) { if (now.set.every((y) => y !== null)) this.sets[x.n] = Uint8Array.from(now.set); } else if (now.sounds[x.v]) this.sounds[x.v][x.n] = now.sounds[x.v];
    } else if (x.op === 'block') {
      if (x.k < VOICES) for (const n of upTo(SOUNDS)) this.sounds[x.k][n] = tidy(x.data.subarray(n * SOUND, (n + 1) * SOUND)); else for (const n of upTo(SETS)) this.sets[n] = x.data.slice(n * VOICES, (n + 1) * VOICES).map((y) => y & 7);
    } else return false;
    return true;
  }
  /** The set with its six sounds, null while one is missing. */
  kit(n) { const s = this.sets[n]; return s && upTo(VOICES).every((v) => this.sounds[v][s[v]]) ? Uint8Array.from([...s, ...upTo(VOICES).flatMap((v) => [...this.sounds[v][s[v]]])]) : null; }
  inUse() { const { set, sounds } = this.now; return sounds.every(Boolean) && set.every((x) => x !== null) ? Uint8Array.from([...set, ...sounds.flatMap((s) => [...s])]) : null; }
  get placed() { return this.sets.some(Boolean) || this.sounds.some((l) => l.some(Boolean)); }
}
export const gather = (msgs) => { const m = new Memory(); for (const x of msgs) m.take(x); return m; };
/** Plays a set: its numbers first (the unit then loads the stored sounds), then the sounds as they are here. */
export const inUse = (d, ch) => [change(ch, null, ...upTo(VOICES).flatMap((v) => [v, d[v]])), ...upTo(VOICES).map((v) => all(ch, v, soundOf(d, v)))];
export const storeSound = (ch, v, n, data) => [all(ch, v, data), store(ch, v, n)];
export const storeSet = (ch, n, numbers) => [change(ch, null, ...upTo(VOICES).flatMap((v) => [v, numbers[v]])), store(ch, null, n)];
