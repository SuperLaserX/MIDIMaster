// The Korg Poly-800 II, the Poly-800 with Korg's MIDI dump kit and the EX-800: one memory dump, laid out alike. From their own programs
// (tools/korg/poly800/board.mjs runs them) with the names of the Poly-800 II owner's manual; docs/devices/korg-poly800.md.
//   F0 42 21 id 10 F7                               -> the dump. (Any third byte but 20.) id: 0C Poly-800 II, 06 Poly-800, 01 EX-800
//   F0 42 21 id <each byte as low, high nibble> <sum of the bytes, the same way> F7    the whole memory, written as it arrives
//   F0 42 21 id 20 F7                               <- a dump that did not arrive whole (nothing says that one did)
// The memory is the only thing they send or take: no message sets one value or the sound being played.
import { writeParam } from '../../core/model/memmap.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i), opts = (...t) => t.map((x, i) => [i, x]);
export const COUNT = 64, CHORD = 8, FAMILY = 'korg-poly800', LOW = 36, HIGH = 84;
/** A program's number as on the unit: 11-88, digits 1 to 8. */
export const label = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;

/** size: bytes in the dump; seq, seqLen: the sequence; chord; prog, one: the programs and the bytes of one. */
const OLD = { size: 0x661, seq: 1, seqLen: 0x100, chord: 0x102, prog: 0x120, one: 21, two: false };
export const MODELS = {
  ii: { key: 'ii', id: 'korg-poly800ii', name: 'Poly-800 II', model: 0x0c, size: 0xa80, seq: 1, seqLen: 1000, chord: 0x3f1, prog: 0x400, one: 26, two: true, pcSetting: '88', channelSetting: '87', clockSetting: '86' },
  mdk: { ...OLD, key: 'mdk', id: 'korg-poly800', name: 'Poly-800', model: 0x06, pcSetting: '87', channelSetting: '86', clockSetting: '88' },
  ex: { ...OLD, key: 'ex', id: 'korg-ex800', name: 'EX-800', model: 0x01, bend: 0x10a, pcSetting: '86', channelSetting: '85', clockSetting: '88' },
};

// ------------------------------------------------------------------ a program
const field = (offset, shift, bits) => ({ offset, size: 1, get: (d) => (d[offset] >> shift) & ((1 << bits) - 1), set: (d, v) => { d[offset] = (d[offset] & ~(((1 << bits) - 1) << shift) & 255) | (v << shift); } });
/** A value of a run of bits from byte `from` on, low bits first. */
const wide = (bit, bits, from) => {
  const o = from + (bit >> 3), s = bit & 7, m = (1 << bits) - 1;
  if (s + bits <= 8) return field(o, s, bits);
  return { offset: o, size: 2, get: (d) => ((d[o] | (d[o + 1] << 8)) >> s) & m, set: (d, v) => { const w = ((d[o] | (d[o + 1] << 8)) & ~(m << s)) | (v << s); d[o] = w & 255; d[o + 1] = (w >> 8) & 255; } };
};
/** DCO 1's level: its upper three bits at the top of byte 4, the lower two at the bottom of byte 5. */
const LEVEL1 = { offset: 4, size: 2, get: (d) => ((d[4] >> 5) << 2) | (d[5] & 3), set: (d, v) => { d[4] = (d[4] & 31) | ((v >> 2) << 5); d[5] = (d[5] & 0xfc) | (v & 3); } };
/** The chorus of the old ones: the bit is set while it is off. */
const CHORUS = { offset: 2, size: 1, get: (d) => (d[2] >> 7) ^ 1, set: (d, v) => { d[2] = (d[2] & 127) | (v ? 0 : 128); } };
const OFF_ON = { options: opts('Off', 'On'), control: 'switch' };
export const G = { dco1: 'DCO 1', dco2: 'DCO 2', dco: 'DCO', vcf: 'VCF', mg: 'MG', deg1: 'DEG 1', deg2: 'DEG 2', deg3: 'DEG 3', delay: 'Digital Delay', eq: 'Equalizer', fx: 'Chorus' };
export const STAGES = [['attack', 'Attack'], ['decay', 'Decay'], ['bp', 'Break Point'], ['slope', 'Slope'], ['sustain', 'Sustain'], ['release', 'Release']];
const DOUBLE = 'Heard in DOUBLE only.';

/** Panel numbers: [Poly-800 II, Poly-800 and EX-800]; null: the unit has no such setting. */
function table() {
  const list = [], P = (group, key, name, nums, at, extra) => list.push({ group, key, name, nums, at, extra });
  [1, 2].forEach((n) => {
    const g = G[`dco${n}`], s = n - 1, more = n === 2 ? DOUBLE : '';
    P(g, `oct${n}`, 'Octave', [`${n}1`, `${n}1`], field(0, 2 * s, 2), { options: opts('1 LOW', '2 MIDDLE', '3 HIGH'), help: more });
    P(g, `wave${n}`, 'Waveform', [`${n}2`, `${n}2`], field(0, 4 + 2 * s, 2), { options: opts('1 Square', '2 Sawtooth'), help: ['Square: the footages at the same level. Sawtooth: each higher footage at half the level.', more].filter(Boolean).join(' ') });
    ["16'", "8'", "4'", "2'"].forEach((f, k) => P(g, `f${n}${k}`, f, [`${n}${3 + k}`, `${n}${3 + k}`], field(1, 4 * s + k, 1), { ...OFF_ON, help: [k === 3 ? 'With Octave HIGH, the top octave sounds an octave lower.' : '', more].filter(Boolean).join(' ') }));
    P(g, `level${n}`, 'Level', [`${n}7`, `${n}7`], n === 1 ? LEVEL1 : field(5, 2, 5), { max: 31, help: [`${G[`deg${n}`]} moves it.`, more].filter(Boolean).join(' ') });
  });
  P(G.dco, 'mode', 'Mode', ['18', '18'], field(2, 6, 1), { options: opts('1 WHOLE, 8 voices', '2 DOUBLE, 4 voices'), help: 'WHOLE plays DCO 1. DOUBLE plays both, with half the voices.' });
  P(G.dco, 'interval', 'Interval', ['28', '31'], field(3, 0, 4), { max: 12, help: `DCO 2 above DCO 1, in semitones. ${DOUBLE}` });
  P(G.dco, 'detune', 'Detune', ['38', '32'], field(2, 0, 2), { options: opts('0', '1', '2', '3'), help: `DCO 2 lower than DCO 1, by up to 20 cents. ${DOUBLE}` });
  P(G.dco, 'noise', 'Noise Level', ['37', '33'], field(3, 4, 4), { max: 15, help: 'DEG 3 moves it.' });
  P(G.vcf, 'cutoff', 'Cutoff', ['31', '41'], field(6, 0, 7), { max: 99 });
  P(G.vcf, 'reso', 'Resonance', ['32', '42'], field(20, 2, 4), { max: 15, help: 'Near 15 the filter sounds by itself.' });
  P(G.vcf, 'track', 'Keyboard Track', ['33', '43'], field(20, 6, 2), { options: opts('0 OFF', '1 HALF', '2 FULL') });
  P(G.vcf, 'polarity', 'EG Polarity', ['34', '44'], field(4, 4, 1), { options: opts('1 inverted', '2 normal') });
  P(G.vcf, 'egInt', 'EG Intensity', ['35', '45'], field(4, 0, 4), { max: 15, help: 'How far DEG 3 moves the cutoff.' });
  P(G.vcf, 'trigger', 'EG Trigger', ['36', '46'], field(6, 7, 1), { options: opts('1 SINGLE', '2 MULTI'), help: 'SINGLE: DEG 3 starts again only after all keys are released. MULTI: with each key.' });
  P(G.fx, 'chorus', 'Chorus', [null, '48'], CHORUS, OFF_ON);
  P(G.mg, 'mgFreq', 'Frequency', ['81', '81'], field(7, 0, 4), { max: 15 });
  P(G.mg, 'mgDelay', 'Delay', ['82', '82'], field(7, 4, 4), { max: 15, help: 'The time before it starts.' });
  P(G.mg, 'mgDco', 'DCO', ['83', '83'], field(8, 0, 4), { max: 15, help: 'Vibrato.' });
  P(G.mg, 'mgVcf', 'VCF', ['84', '84'], field(8, 4, 4), { max: 15, help: 'It moves the cutoff.' });
  [1, 2, 3].forEach((n) => STAGES.forEach(([k, name], i) => P(G[`deg${n}`], `${k}${n}`, name, [`${n + 3}${i + 1}`, `${n + 4}${i + 1}`], wide(5 * (6 * (n - 1) + i), 5, 9), {
    max: 31, help: { bp: 'The level where Decay ends and Slope starts.', slope: 'The time from Break Point to Sustain.', attack: '0 is the fastest.' }[k] ?? '',
  })));
  P(G.delay, 'time', 'Time', ['71', null], field(21, 0, 7), { max: 99, help: 'Up to about 1 second.' });
  P(G.delay, 'feedback', 'Feedback', ['72', null], field(22, 0, 4), { max: 15 });
  P(G.delay, 'modFreq', 'Mod Frequency', ['73', null], field(23, 0, 5), { max: 31 });
  P(G.delay, 'modInt', 'Mod Intensity', ['74', null], field(24, 0, 5), { max: 31 });
  P(G.delay, 'effect', 'Effect Level', ['75', null], field(22, 4, 4), { max: 15 });
  const db = upTo(13).map((v) => [v, v > 6 ? `+${v - 6}` : String(v - 6)]);
  P(G.eq, 'treble', 'Treble', ['76', null], field(25, 0, 4), { options: db, control: 'list', help: 'Around 2 kHz.' });
  P(G.eq, 'bass', 'Bass', ['77', null], field(25, 4, 4), { options: db, control: 'list', help: 'Around 300 Hz.' });
  return list;
}
const SLOTTED = new Map();
/** The settings of a program on a model, each with its number on the panel. */
export function programParams(L) {
  if (!SLOTTED.has(L.two)) {
    SLOTTED.set(L.two, table().filter((x) => x.nums[L.two ? 0 : 1]).map(({ group, key, name, nums, at, extra: { help, ...extra } }) => {
      const no = nums[L.two ? 0 : 1];
      return { group, key, label: name, no, min: 0, ...at, ...extra, help: [`Setting ${no}.`, help].filter(Boolean).join(' ') };
    }));
  }
  return SLOTTED.get(L.two);
}
export const topOf = (p) => (p.options ? p.options.at(-1)[0] : p.max);
/** Every value in its range: what the unit itself would keep. Bits that mean nothing go to 0. */
export function tidyProgram(L, d) {
  const o = new Uint8Array(L.one);
  for (const p of programParams(L)) p.set(o, Math.min(topOf(p), p.get(d)));
  return o;
}
export function initProgram(L) {
  const d = new Uint8Array(L.one), by = new Map(programParams(L).map((p) => [p.key, p]));
  const v = { oct1: 1, oct2: 1, wave1: 1, wave2: 1, f11: 1, f21: 1, level1: 31, level2: 31, cutoff: 60, track: 1, polarity: 1, egInt: 5, trigger: 1, mgFreq: 8, treble: 6, bass: 6 };
  for (const n of [1, 2, 3]) Object.assign(v, { [`bp${n}`]: 31, [`sustain${n}`]: 31, [`release${n}`]: 5 });
  for (const [k, x] of Object.entries(v)) if (by.has(k)) writeParam(d, by.get(k), x);
  return d;
}
/** Between the two generations: the same first 21 bytes; the delay and equalizer start as they do without them, the chorus is the old one's. */
export function convertProgram(from, to, d) {
  const o = initProgram(to);
  o.set(d.subarray(0, 21));
  if (from.two !== to.two) o[2] = (o[2] & 127) | (to.two ? 0 : 128); // (the chorus: the Poly-800 II has none)
  if (from.two && to.two) o.set(d.subarray(21, 26), 21);
  return tidyProgram(to, o);
}

// ------------------------------------------------------------------ the memory
export const programAt = (L, m, i) => m.slice(L.prog + i * L.one, L.prog + (i + 1) * L.one);
export const withProgram = (L, m, i, d) => { const o = Uint8Array.from(m); o.set(d, L.prog + i * L.one); return o; };
/** The chord memory: semitones above the lowest key held, the highest first, ended by 0. */
export const chordOf = (L, m) => { const c = [...m.subarray(L.chord, L.chord + CHORD)], n = c.indexOf(0); return n < 0 ? c.slice(0, 7) : c.slice(0, n); };
export const chordBytes = (list) => { const o = new Uint8Array(CHORD), s = [...new Set(list.filter((v) => v > 0 && v <= HIGH - LOW))].sort((a, b) => b - a).slice(0, 7); o.set(s); return o; };

// ------------------------------------------------------------------ the sequence: a step is a sixteenth note
/** MARK: where the unit records. A note is stored as its MIDI note less KEY; the unit records and plays 36-84. */
export const END = 0, REST = 1, TIE = 2, MARK = 3, KEY = 24, TICKS = 6, STEP_NOTES = 8;
/** Steps of a sequence: [] a rest, 'tie', or its MIDI notes. */
export function sequenceOf(L, m) {
  const out = [], b = m.subarray(L.seq, L.seq + L.seqLen);
  for (let i = 0; i < b.length && b[i] !== END && b[i] !== MARK;) {
    if (b[i] === REST) { out.push([]); i++; continue; }
    if (b[i] === TIE) { out.push('tie'); i++; continue; }
    const notes = [];
    while (i < b.length && b[i] !== END) { const v = b[i++]; notes.push((v & 127) + KEY); if (v & 128) break; }
    out.push(notes);
  }
  return out;
}
/** Bytes a sequence takes, and the most there is room for: the unit ends it with a 0. */
export const roomOf = (L) => L.seqLen - 1;
export const costOf = (steps) => steps.reduce((n, s) => n + (s === 'tie' ? 1 : Math.max(1, s.length)), 0);
export function sequenceBytes(L, steps) {
  const o = new Uint8Array(L.seqLen), n = costOf(steps);
  if (n > roomOf(L)) throw new Error(`The sequence is too long: ${n} of ${roomOf(L)} places. A step takes one place for each note, a rest or a tie one.`);
  let i = 0;
  for (const s of steps) { if (s === 'tie') o[i++] = TIE; else if (!s.length) o[i++] = REST; else s.forEach((v, k) => { o[i++] = (v - KEY) | (k === s.length - 1 ? 128 : 0); }); }
  return o;
}

/** The memory as the unit can hold it: values out of range drawn in, a spare byte left as it is. */
export function tidyMemory(L, m) {
  const o = Uint8Array.from({ length: L.size }, (_, i) => m[i] ?? 0);
  o[0] &= 15;
  for (let i = 0; i < COUNT; i++) o.set(tidyProgram(L, programAt(L, o, i)), L.prog + i * L.one);
  if (L.two) for (const a of [0x3f9, 0x3fa, 0x3fb]) o[a] &= 1; else o[0x660] = 0; // the last byte of the old ones: the unit's own mark while it loads
  if (L.bend) o[L.bend] = Math.min(64, o[L.bend]);
  return o;
}
/** Whether the values are ones the unit can hold (a dump that arrived whole from one is). */
export const sound = (L, m) => m.length === L.size && upTo(COUNT).every((i) => { const d = programAt(L, m, i); return programParams(L).every((p) => p.get(d) <= topOf(p)); });
export function initMemory(L) {
  const m = new Uint8Array(L.size);
  for (let i = 0; i < COUNT; i++) m.set(initProgram(L), L.prog + i * L.one);
  if (L.two) m[0x3fb] = 1;
  if (L.bend) m[L.bend] = 32;
  return m;
}

// ------------------------------------------------------------------ messages
export const request = (L) => [0xf0, 0x42, 0x21, L.model, 0x10, 0xf7];
export const refusal = (L) => [0xf0, 0x42, 0x21, L.model, 0x20, 0xf7];
export function dump(L, m) {
  if (m.length !== L.size) throw new Error('not a whole memory');
  const o = [0xf0, 0x42, 0x21, L.model]; let s = 0;
  for (const b of m) { o.push(b & 15, b >> 4); s += b; }
  return Uint8Array.from([...o, s & 15, (s >> 4) & 15, 0xf7]);
}
/** 'request', 'refusal', 'dump' (of the right length), 'part' (a dump of another length) or null. */
export function kindOf(b, L) {
  if (!b || b[0] !== 0xf0 || b[1] !== 0x42 || (b[2] & 0xf0) !== 0x20 || b[3] !== L.model) return null;
  if (b.length === 6) return b[4] === 0x10 ? 'request' : b[4] === 0x20 ? 'refusal' : null;
  return b.length === 2 * L.size + 7 ? 'dump' : b.length > 7 ? 'part' : null;
}
/** The memory in a dump, or null when it is not one or its sum is wrong. */
export function memoryOf(b, L) {
  if (kindOf(b, L) !== 'dump') return null;
  const m = new Uint8Array(L.size), at = (k) => b[4 + 2 * k] | (b[5 + 2 * k] << 4);
  let s = 0;
  for (let k = 0; k < L.size; k++) { const v = at(k); if (v > 255 || b[4 + 2 * k] > 15) return null; m[k] = v; s += v; }
  return at(L.size) === (s & 255) ? m : null;
}
