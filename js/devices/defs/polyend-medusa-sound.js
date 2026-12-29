// Dreadbox / Polyend Medusa: the 240 bytes of a sound and the 17952 of a sequence, as OS 4.0.1 keeps them. One list of
// fields serves both: a step of a sequence holds its own copy of the sound's bytes and a bit per field that says "this step
// changes it" (LOCKS). docs/devices/polyend-medusa.md has the layout.

import * as T from './polyend-medusa-data.js';
import { SOUND_BYTES, SEQUENCE_BYTES } from './polyend-medusa-protocol.js';

const FULL = 4095;
const s8 = (x) => (x << 24) >> 24, w = (d, i) => d[i] | (d[i + 1] << 8), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const number = (t) => { const n = Number(String(t).trim().replace(',', '.').replace(/[^0-9.+-].*$/, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };
const signed = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ kinds of fields: read(d, at), write(d, at, v)
const lock = (at, mask) => T.LOCKS[`${at}.${mask}`];
/** A setting in some bits of a byte. */
const list = (key, label, group, at, mask, names, more = {}) => {
  const shift = Math.log2(mask & -mask);
  return { key, label, group, at, options: names.map((n, i) => [i, n]), min: 0, max: names.length - 1, lock: lock(at, mask),
    read: (d, o = 0) => Math.min(names.length - 1, (d[o + at] & mask) >> shift), write: (d, v, o = 0) => { d[o + at] = (d[o + at] & ~mask) | ((v << shift) & mask); }, text: (v) => names[v] ?? String(v), ...more };
};
/** A 12-bit value; the Medusa shows it as 0-127. */
const level = (key, label, group, at, more = {}) => ({ key, label, group, at, min: 0, max: FULL, lock: lock(at, 255), wide: true,
  read: (d, o = 0) => Math.min(FULL, w(d, o + at)), write: (d, v, o = 0) => { d[o + at] = v & 255; d[o + at + 1] = v >> 8; },
  text: (v) => String(v >> 5), parse: (t) => { const n = number(t); return n == null ? null : Math.floor((clamp(Math.round(n), 0, 127) * FULL) / 127); }, ...more });
/** A signed byte. */
const steps = (key, label, group, at, max, more = {}) => ({ key, label, group, at, min: -max, max, lock: lock(at, 255), read: (d, o = 0) => clamp(s8(d[o + at]), -max, max), write: (d, v, o = 0) => { d[o + at] = v & 255; },
  text: signed, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n), -max, max); }, ...more });

const runText = (runs, v) => { let lo = 0, hi = runs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (runs[m][0] <= v) lo = m; else hi = m - 1; } return runs[lo][1]; };
const runParse = (runs) => (t) => { const n = String(t).replace(/\s|hz/gi, ''); const i = runs.findIndex(([, x]) => x.replace(/hz/i, '') === n); if (i >= 0) return runs[i][0]; const x = number(n); if (x == null || n.includes('/')) return null;
  let best = 0; runs.forEach(([, y], k) => { if (Math.abs(parseFloat(y) - x) < Math.abs(parseFloat(runs[best][1]) - x)) best = k; }); return runs[best][0]; };

const OFF_ON = ['Off', 'On'], WAVES = ['Saw', 'Pulse', 'Triangle', 'Sine'], OCTAVES = ['-1', '0', '+1'];
export const MODES = ['M (mono)', 'P1 (3 voices)', 'P2 (6 voices)', 'DFM (digital FM)'];
const FILTERS = ['Low-pass 12 dB', 'Low-pass 24 dB', 'High-pass 6 dB'];
const RATIO_TOP = 16, topOf = (d, o = 0) => ((d[o + 0xb0] & 3) === 3 ? RATIO_TOP : 12);
const STORED = 'The Medusa has no MIDI message for this: it goes there with Store.';

// ------------------------------------------------------------------ the sound
const ENVS = [['env1', 'Envelope 1', 0x5a, 57, 58], ['env2', 'Envelope 2', 0x6a, 65, 66], ['env3', 'Envelope 3', 0x7a, 73, 74], ['envf', 'Filter envelope', 0x8a, null, 82], ['enva', 'Amp envelope', 0x9a, null, 90]];
const fields = [
  list('mode', 'Play mode', 'Voice', 0xb0, 3, MODES, { cc: 38, relayout: true, help: 'M: one voice of all six oscillators. P1: three voices of an analog and a digital oscillator. P2: six voices of one oscillator. DFM: six digital FM voices on the MIDI channels used, and an analog mono voice on channel 9.' }),
  list('algorithm', 'DFM algorithm', 'Voice', 0xb7, 0xe0, T.ALGORITHMS, { cc: 3, when: (d) => fmOf(d), help: 'How the three operators feed each other.' }),
  level('glide', 'Glide', 'Voice', 0xc0, { cc: 5 }),
  list('priority', 'Voice priority', 'Voice', 0xb7, 0x10, ['First', 'Next'], { help: 'P1 and P2. First: a note takes the first free oscillator. Next: the notes go round the oscillators, so long releases can end.' }),
  list('skip', 'Skip muted voices', 'Voice', 0xaa, 1, OFF_ON),
];
for (const [kind, name, at, cc] of [['a', 'Analog', 0, [[9, 10, 7, 8, 44], [13, 14, 11, 12, 45], [17, 18, 15, 16, 46]]], ['d', 'Digital', 0x12, [[21, 22, 19, 20, 48], [25, 26, 23, 24, 49], [29, 30, 27, 28, 50]]]]) {
  for (let i = 0; i < 3; i++) {
    const g = `${name} osc ${i + 1}`, o = at + 6 * i, k = `${kind}${i + 1}`, c = cc[i], digital = kind === 'd';
    fields.push(
      list(`${k}wave`, 'Wave', g, o, 7, digital ? [...WAVES, 'Wavetable'] : WAVES, { cc: c[0], relayout: digital }), list(`${k}oct`, 'Octave', g, o, 0x18, OCTAVES, { cc: c[1] }),
      steps(`${k}tune`, 'Tune', g, o + 1, 12, { cc: c[2], table: 'CC_TUNE', ...(digital ? { ratio: true, max: RATIO_TOP, read: (d, at = 0) => clamp(s8(d[at + o + 1]), -12, topOf(d, at)), help: 'Semitones. In the DFM mode: the ratio of this operator.' } : { help: 'Semitones' }) }),
      steps(`${k}fine`, 'Fine tune', g, o + 2, 100, { cc: c[3], table: 'CC_FINE', help: 'Cents. MIDI reaches 128 of the 201 values: a change here plays the nearest one, Store keeps it exactly.' }),
      level(`${k}level`, 'Level', g, o + 4, { cc: c[4] }));
  }
}
fields.push(
  level('fmosc', 'FM osc 1, 2', 'Analog', 0xac, { cc: 31, help: 'Analog oscillator 3 modulates the pitch of analog 1 and 2.' }), level('pw', 'Pulse width', 'Analog', 0xb8, { cc: 33, help: '50 % to 95 %, for the pulse waves of the three analog oscillators.' }),
  list('sync2', 'Sync 2 to 1', 'Analog', 0xaa, 2, OFF_ON, { cc: 36 }), list('sync3', 'Sync 3 to 2', 'Analog', 0xaa, 4, OFF_ON, { cc: 37 }),
  level('noise', 'Noise colour', 'Analog', 0xb2, { cc: 34, help: 'From brown (low) to violet (high).' }), level('noiselevel', 'Noise level', 'Analog', 0xb4, { cc: 47 }),
  { key: 'wavetable', label: 'Wavetable', group: 'Wavetable', at: 0xdc, options: Array.from({ length: 64 }, (_, i) => [i, `Wavetable ${i + 1}`]), min: 0, max: 63, read: (d, o = 0) => Math.min(63, d[o + 0xdc]), write: (d, v, o = 0) => { d[o + 0xdc] = v; }, text: (v) => `Wavetable ${v + 1}`, help: `One of the 64 of the unit, for the three digital oscillators. ${STORED}` },
  { ...level('posall', 'Position, all', 'Wavetable', 0x24, { cc: 35, relayout: true, help: 'Sets the three positions below: MIDI has one message for all.' }), lock: undefined, alias: true, write: (d, v, o = 0) => { for (const at of [0x24, 0x26, 0x28]) { d[o + at] = v & 255; d[o + at + 1] = v >> 8; } } },
  ...[0, 1, 2].map((i) => level(`pos${i + 1}`, `Position ${i + 1}`, 'Wavetable', 0x24 + 2 * i, { help: STORED })),
  level('cutoff', 'Cutoff', 'Filter', 0xba, { cc: 40 }),
  { ...level('resonance', 'Resonance', 'Filter', 0xbc, { cc: 41 }), read: (d, o = 0) => FULL - Math.min(FULL, w(d, o + 0xbc)), write: (d, v, o = 0) => { d[o + 0xbc] = (FULL - v) & 255; d[o + 0xbd] = (FULL - v) >> 8; } },
  level('track', 'Key track', 'Filter', 0xbe, { cc: 43 }), level('fmfilter', 'FM filter', 'Filter', 0xae, { cc: 119, help: 'Analog oscillator 3 modulates the cutoff.' }),
  list('filter', 'Type', 'Filter', 0xaa, 0x30, FILTERS, { cc: 42 }),
);
// the program itself keeps the filter envelope on the cutoff and the amp envelope on the level, switched on: `fix`
const fix = (d) => { d[0x98] = (d[0x98] & 0xc0) | 3; d[0xa8] = (d[0xa8] & 0x40) | 0x82; return d; };
ENVS.forEach(([k, g, o, ccTarget, ccLoop], n) => {
  const of = (at) => T.CC_LEVEL[at];
  fields.push(
    ...(n < 4 ? [list(`${k}on`, 'On', g, o + 14, 0x80, OFF_ON)] : []), list(`${k}loop`, 'Loop', g, o + 14, 0x40, OFF_ON, { cc: ccLoop }),
    ...(ccTarget ? [list(`${k}target`, 'Target', g, o + 14, 0x3f, T.TARGETS, { cc: ccTarget })] : []), level(`${k}amount`, 'Amount', g, o, { cc: of(o) }),
    level(`${k}delay`, 'Delay', g, o + 2, { cc: of(o + 2) }), level(`${k}attack`, 'Attack', g, o + 4, { cc: of(o + 4) }), level(`${k}decay`, 'Decay', g, o + 8, { cc: of(o + 8) }),
    level(`${k}sustain`, 'Sustain', g, o + 10, { cc: of(o + 10) }), level(`${k}release`, 'Release', g, o + 12, { cc: of(o + 12) }));
});
for (let k = 0; k < 5; k++) {
  const o = 0x2a + 8 * k, g = `LFO ${k + 1}`, c = 91 + 5 * k, id = `lfo${k + 1}`;
  fields.push(list(`${id}on`, 'On', g, o + 6, 0x40, OFF_ON), list(`${id}sync`, 'Sync', g, o + 6, 0x80, OFF_ON, { cc: c + 4, relayout: true, help: 'The rate as a part of the tempo.' }), list(`${id}target`, 'Target', g, o + 6, 0x3f, T.TARGETS, { cc: c + 3 }),
    { ...level(`${id}rate`, 'Rate', g, o, { cc: c }), rate: (d, at = 0) => (d[at + o + 6] & 0x80 ? T.RATE_SYNC : T.RATE), text: (v) => runText(T.RATE, v), parse: runParse(T.RATE) },
    level(`${id}wave`, 'Wave', g, o + 2, { cc: c + 1, help: 'Goes from sine over pulse, saw and triangle to falling saw.' }), level(`${id}amount`, 'Amount', g, o + 4, { cc: c + 2 }));
}
/** A number with a decimal part in a coarser unit: writing what is there already leaves its bytes alone. */
const single32 = (at, unit, min, max) => {
  const read = (d, o = 0) => { const v = view(d).getFloat32(o + at, true); return Number.isFinite(v) ? clamp(Math.round(v * unit), min, max) : clamp(0, min, max); };
  return { read, write: (d, v, o = 0) => { if (!Number.isFinite(view(d).getFloat32(o + at, true)) || read(d, o) !== v) view(d).setFloat32(o + at, v / unit, true); } };
};
const float = (key, label, at, [min, max]) => ({ key, label, group: 'Pads and controllers', at, min: Math.round(min * 1000), max: Math.round(max * 1000), ...single32(at, 1000, Math.round(min * 1000), Math.round(max * 1000)), lock: lock(at, 255) });
// the Medusa shows them times 100. Its menu goes down to -100 for all three, but what it loads it checks, and there Y and Z end at 0
const [AX, AY, AZ] = [['x', 0xc4, -1], ['y', 0xcc, 0], ['z', 0xd4, 0]].map(([k, at, min]) => ({ ...float(`${k}amount`, `${k.toUpperCase()} amount`, at, [min, 1]), text: (v) => String(Math.round(v / 10)),
  parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * 10), min * 1000, 1000); }, help: min ? STORED : `${STORED} The Medusa makes a stored amount below 0 to 0.` }));
fields.push(
  list('xtarget', 'X target (pitch bend)', 'Pads and controllers', 0xc2, 255, T.TARGETS, { cc: 116 }), AX, list('ytarget', 'Y target (mod wheel)', 'Pads and controllers', 0xc8, 255, T.TARGETS, { cc: 117 }), AY,
  list('ztarget', 'Z target (aftertouch)', 'Pads and controllers', 0xd0, 255, T.TARGETS, { cc: 118 }), AZ,
  list('smoothing', 'Smoothing', 'Pads and controllers', 0xaa, 0x40, OFF_ON, { help: 'Smooths the sound changes of the steps while the sequencer runs.' }), list('scale', 'Scale', 'Pads and controllers', 0xd9, 255, T.SCALES),
  { key: 'layout', label: 'Layout', group: 'Pads and controllers', at: 0xdb, min: 1, max: 9, options: Array.from({ length: 9 }, (_, i) => [i + 1, i < 8 ? `${i + 1}: a row up is ${i + 1} semitone${i ? 's' : ''}` : '9: own layout']), read: (d, o = 0) => clamp(d[o + 0xdb], 1, 9), write: (d, v, o = 0) => { d[o + 0xdb] = v; }, text: String },
  { key: 'root', label: 'Root note', group: 'Pads and controllers', at: 0xda, min: 12, max: 11 + T.ROOTS.length, options: T.ROOTS.map((n, i) => [12 + i, n]), read: (d, o = 0) => clamp(d[o + 0xda], 12, 11 + T.ROOTS.length), write: (d, v, o = 0) => { d[o + 0xda] = v; }, text: (v) => T.ROOTS[v - 12] },
);
/** For a store: in the format of now, as the Medusa marks a sound it brought up to date, so that it keeps the tuning. */
export const soundBytes = (d) => { const o = Uint8Array.from(d); o[FORMAT] = NOW; return fix(o); };
export const FIELDS = fields;
export const FIELD = new Map(fields.map((f) => [f.key, f]));
const fmOf = (d) => (d[0xb0] & 3) === 3;

// ------------------------------------------------------------------ the page's parameters and their controllers
const nearest = (table, v) => { let b = 0; table.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(table[b] - v) || (Math.abs(x - v) === Math.abs(table[b] - v) && Math.abs(i - 63) < Math.abs(b - 63))) b = i; }); return b; };
const tableOf = (f, d) => (f.ratio && d && fmOf(d) ? T.CC_RATIO : T[f.table]);
/** The controller value that puts a field where it is, as near as MIDI gets. */
export function ccValue(f, v, d) {
  if (f.options) return T.CC_LIST[f.cc]?.[v] ?? null;
  if (f.table) return nearest(tableOf(f, d), v);
  return Math.round((v * 127) / FULL);
}
/** What the Medusa makes of a controller: the field's value. */
export function fromCc(f, x, d) {
  if (f.options) { const at = T.CC_LIST[f.cc]; let best = 0; at.forEach((c, i) => { if (Math.abs(c - x) < Math.abs(at[best] - x)) best = i; }); return best; }
  return f.table ? tableOf(f, d)[x] : Math.floor((x * FULL) / 127);
}
export const BY_CC = new Map(fields.filter((f) => f.cc != null).map((f) => [f.cc, f]));

const param = (f) => {
  const p = { key: f.key, label: f.label, group: f.group, offset: f.at, size: f.wide ? 2 : 1, field: f, relayout: f.relayout, get: (d) => f.read(d), set: (d, v) => f.write(d, v), help: f.help ?? (f.cc == null ? STORED : undefined) };
  if (f.options) p.options = f.options; else Object.assign(p, { min: f.min, max: f.max, control: 'knob', format: f.text, parse: f.parse });
  if (f.rate) p.dynamic = (d) => ({ format: (v) => runText(f.rate(d), v), parse: runParse(f.rate(d)) });
  if (f.ratio) p.dynamic = (d) => (fmOf(d) ? { label: 'Ratio', max: RATIO_TOP, format: (v) => T.RATIOS[v + 12], parse: (t) => { const x = String(t).trim(), i = x === '1' ? 12 : T.RATIOS.indexOf(x); return i < 0 ? null : i - 12; } } : { max: 12 });
  if (f.when) p.dynamic = (d) => ({ hidden: !f.when(d) });
  return p;
};
export const PARAMS = fields.map(param);

const text = (f, v, d, at = 0) => (f.rate ? runText(f.rate(d, at), v) : f.text(v));

// ------------------------------------------------------------------ what the Medusa makes of a sound it loads
const WORDS = [4, 0x0a, 0x10, 0x16, 0x1c, 0x22, 0x24, 0x26, 0x28, ...[0, 1, 2, 3, 4, 5].flatMap((k) => [0x2a, 0x2c, 0x2e].map((a) => a + 8 * k)), ...[0, 1, 2, 3, 4].flatMap((k) => [0x5c, 0x5e, 0x60, 0x62, 0x64, 0x66].map((a) => a + 16 * k)), 0xac, 0xae, 0xb2, 0xb4, 0xb8, 0xba, 0xbc, 0xbe, 0xc0];
const FORMAT = 0xdd, NOW = 0x11;
/** The sound at `o` with every value brought into its range, as the unit does with each sound and each step it loads. */
export function checkSound(d, o = 0, step = false) {
  const word = (i, v) => { d[o + i] = v & 255; d[o + i + 1] = v >> 8; }, bits = (i, m, top) => { const sh = Math.log2(m & -m), v = (d[o + i] & m) >> sh; if (v > top) d[o + i] = (d[o + i] & ~m) | (top << sh); };
  // 0xdd is the format, twice the same number (1 now). An older sound of the modes P1 and P2 loses its tuning, once.
  const lo = d[o + FORMAT] & 15, old = lo !== d[o + FORMAT] >> 4 || lo === 15 || lo === 0, mode = d[o + 0xb0] & 3, voices = !step && old && (mode === 1 || mode === 2);
  if (!step && old) d[o + FORMAT] = voices ? NOW : d[o + FORMAT] & 0xf0;
  for (let k = 0; k < 6; k++) { const i = 6 * k; bits(i, 7, k < 3 ? 3 : 4); bits(i, 0x18, 2); d[o + i + 1] = voices ? 0 : clamp(s8(d[o + i + 1]), -12, k < 3 ? 12 : topOf(d, o)) & 255; d[o + i + 2] = voices ? 0 : clamp(s8(d[o + i + 2]), -100, 100) & 255; }
  for (const i of WORDS) if (w(d, o + i) > FULL) word(i, FULL);
  for (let k = 0; k < 5; k++) { const i = 0x5a + 16 * k, v = w(d, o + i); if (v & 0x8000) word(i, 0); else if (v > FULL) word(i, FULL); bits(i + 14, 0x3f, 40); }
  for (let k = 0; k < 6; k++) bits(0x30 + 8 * k, 0x3f, 40); // the sixth: a place without a panel, kept as it is
  bits(0xaa, 0x30, 2); bits(0xb7, 0xe0, 4);
  for (const i of [0xc2, 0xc8, 0xd0]) d[o + i] = Math.min(40, d[o + i]);
  const v = view(d);
  for (const [i, min, max] of [[0xc4, -1, 1], [0xcc, 0, FULL], [0xd4, 0, FULL]]) { const x = v.getFloat32(o + i, true); if (Number.isNaN(x)) v.setFloat32(o + i, 0, true); else if (x < min) v.setFloat32(o + i, min, true); else if (x > max) v.setFloat32(o + i, max, true); }
  d[o + 0xd8] = clamp(s8(d[o + 0xd8]), -2, 2) & 255; d[o + 0xd9] = Math.min(39, d[o + 0xd9]); d[o + 0xda] = clamp(d[o + 0xda], 12, 50); d[o + 0xdb] = clamp(d[o + 0xdb], 1, 9); d[o + 0xdc] = Math.min(63, d[o + 0xdc]);
  return d;
}

// ------------------------------------------------------------------ a starting sound of our own
export function initSound() {
  const d = new Uint8Array(SOUND_BYTES), put = (o) => { for (const [k, v] of Object.entries(o)) FIELD.get(k).write(d, v); };
  put({ layout: 5, root: 36, filter: 1, cutoff: FULL, resonance: 0, xtarget: 1, xamount: 0 });
  for (const k of ['a1', 'a2', 'a3', 'd1', 'd2', 'd3']) put({ [`${k}oct`]: 1 });
  put({ a1level: 3000, d1level: 3000 });
  put({ envaamount: FULL, envasustain: FULL, envarelease: 300, envfsustain: FULL });
  fix(d);
  for (let k = 1; k < 6; k++) put({ [`lfo${k}rate`]: 1300 });
  d[FORMAT] = NOW;
  return d;
}

// ------------------------------------------------------------------ the sequence
export const STEPS = 64, LANES = 8;
const HEAD = 0x20, STEP = 0x118, COPY = 8, BITS = 0xf8, BIT_BYTES = 29;
/** The bytes of a sequence as the Medusa keeps it, then LANES bytes of this editor: the fields its lanes show. */
export const SEQUENCE_SIZE = SEQUENCE_BYTES + LANES;
export const LOCKABLE = fields.filter((f) => f.lock !== undefined);
const start = (s) => HEAD + s * STEP, bitAt = (s, f) => [start(s) + BITS + (f.lock >> 3), 1 << (f.lock & 7)];
export const isLocked = (d, s, f) => { const [at, m] = bitAt(s, f); return !!(d[at] & m); };
export const lockValue = (d, s, f) => (isLocked(d, s, f) ? f.read(d, start(s) + COPY) : null);
/** Sets what a step changes (null: nothing); bit 7 of the step says whether it changes anything. */
export function setLock(d, s, f, v) {
  const [at, m] = bitAt(s, f);
  if (v == null) d[at] &= ~m;
  else {
    if (f.ratio && v > 12) d[start(s) + COPY + 0xb0] |= 3; // a ratio over 12 stays only in a copy that says DFM, though nothing else reads that
    f.write(d, v, start(s) + COPY); d[at] |= m;
  }
  let any = false; for (let i = 0; i < BIT_BYTES; i++) any ||= !!d[start(s) + BITS + i];
  d[start(s)] = (d[start(s)] & 0x7f) | (any ? 0x80 : 0);
}
/** The lanes show what the sequence changes most. */
export function withLanes(d) {
  const o = new Uint8Array(SEQUENCE_SIZE); o.set(d.subarray(0, SEQUENCE_BYTES));
  const n = LOCKABLE.map((f, i) => { let c = 0; for (let s = 0; s < STEPS; s++) if (isLocked(o, s, f)) c++; return [i, c]; }).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const used = n.filter(([, c]) => c).slice(0, LANES).map(([i]) => i).sort((a, b) => a - b);
  const first = ['cutoff', 'resonance', 'a1tune', 'd1tune', 'envfamount', 'pos1', 'lfo1rate', 'lfo1amount'].map((k) => LOCKABLE.findIndex((f) => f.key === k));
  for (const i of first) if (used.length < LANES && !used.includes(i)) used.push(i);
  o.set(used, SEQUENCE_BYTES);
  return o;
}
/** The same for a sequence: its head, then the type, the notes and the sound of each step. */
export function checkSequence(d) {
  const v = view(d);
  for (const [at, [min, max], none] of [[0x14, T.TEMPO, 80], [0x18, T.SWING, 50]]) { const x = v.getFloat32(at, true); v.setFloat32(at, Number.isNaN(x) ? none : clamp(x, min, max), true); }
  d[0x1c] = clamp(d[0x1c], 1, STEPS); d[0x1d] = Math.min(3, d[0x1d]);
  for (let s = 0; s < STEPS; s++) { d[start(s)] = (d[start(s)] & 0xe0) | 1; for (let n = 1; n < 7; n++) d[start(s) + n] = clamp(s8(d[start(s) + n]), -1, TOP) & 255; checkSound(d, start(s) + COPY, true); }
  return d;
}
export const sequenceBytes = (d) => d.slice(0, SEQUENCE_BYTES);
export function initSequence() {
  const d = new Uint8Array(SEQUENCE_BYTES), v = view(d);
  d.set([...'sekw1'].map((c) => c.charCodeAt(0)));
  v.setFloat32(0x14, 120, true); v.setFloat32(0x18, 50, true); d[0x1c] = 16;
  for (let s = 0; s < STEPS; s++) { d[start(s)] = 1; d.fill(255, start(s) + 1, start(s) + 7); d.set(initSound(), start(s) + COPY); }
  return withLanes(d);
}
export const lengthOf = (d) => clamp(d[0x1c], 1, STEPS);
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], TOP = 90;
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12)}`;
export function parseNote(t) {
  const x = String(t).trim(); if (!x || x === '-' || x === '.') return -1;
  if (/^\d+$/.test(x)) return clamp(Number(x), 0, TOP);
  const m = /^([a-g])([#b]?)(\d+)$/i.exec(x); if (!m) return null;
  const n = NAMES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * Number(m[3]); return n < 0 || n > TOP ? null : n;
}
const single = (key, label, at, [min, max]) => { const f = single32(at, 10, min * 10, max * 10); return { key, label, group: 'Sequence', offset: at, size: 4, min: min * 10, max: max * 10, control: 'knob', get: (d) => f.read(d), set: (d, v) => f.write(d, v),
  format: (v) => String(v / 10), parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * 10), min * 10, max * 10); } }; };
const laneField = (d, l) => LOCKABLE[Math.min(LOCKABLE.length - 1, d[SEQUENCE_BYTES + l])];
const STEP_TYPES = ['Notes', 'Hold', 'Random'];
export const SEQUENCE_PARAMS = [
  single('tempo', 'Tempo', 0x14, T.TEMPO), single('swing', 'Swing', 0x18, T.SWING),
  { key: 'length', label: 'Length', group: 'Sequence', offset: 0x1c, size: 1, min: 1, max: STEPS, control: 'knob', relayout: true, get: lengthOf, set: (d, v) => { d[0x1c] = v; } },
  { key: 'seqmode', label: 'Mode', group: 'Sequence', offset: 0x1d, size: 1, options: T.SEQ_MODES.map((n, i) => [i, n]), get: (d) => Math.min(3, d[0x1d]), set: (d, v) => { d[0x1d] = v; } },
  ...Array.from({ length: LANES }, (_, l) => ({ key: `lane${l}`, label: `Lane ${l + 1}`, group: 'Lanes', offset: SEQUENCE_BYTES + l, size: 1, relayout: true, options: LOCKABLE.map((f, i) => [i, `${f.group}: ${f.label}`]), get: (d) => Math.min(LOCKABLE.length - 1, d[SEQUENCE_BYTES + l]), set: (d, v) => { d[SEQUENCE_BYTES + l] = v; }, help: 'Which setting of the sound this lane shows. The other changes of the steps stay as they are.' })),
  ...Array.from({ length: STEPS }, (_, s) => [
    { key: `s${s}type`, label: `Type ${s + 1}`, group: 'Steps', offset: start(s), size: 1, options: STEP_TYPES.map((n, i) => [i, n]), get: (d) => Math.min(2, (d[start(s)] >> 5) & 3), set: (d, v) => { d[start(s)] = (d[start(s)] & 0x9f) | (v << 5); } },
    ...Array.from({ length: 6 }, (_, n) => ({ key: `s${s}n${n}`, label: `Note ${n + 1} of step ${s + 1}`, group: 'Steps', offset: start(s) + 1 + n, size: 1, min: -1, max: TOP, format: (v) => (v < 0 ? '-' : noteName(v)), parse: parseNote, get: (d) => clamp(s8(d[start(s) + 1 + n]), -1, TOP), set: (d, v) => { d[start(s) + 1 + n] = v & 255; } })),
    ...Array.from({ length: LANES }, (_, l) => ({ key: `s${s}l${l}`, label: `Lane ${l + 1} of step ${s + 1}`, group: 'Steps', offset: start(s) + COPY, size: 1, min: -1, max: FULL,
      get: (d) => { const f = laneField(d, l), v = lockValue(d, s, f); return v == null ? -1 : v - f.min; }, set: (d, v) => { const f = laneField(d, l); setLock(d, s, f, v < 0 ? null : clamp(v + f.min, f.min, f.max)); }, format: (v) => (v < 0 ? '-' : String(v)) })),
  ]).flat(),
];
export const SEQUENCE_GRID = {
  wide: true, note: 'A step plays up to six notes and can change any setting of the sound while it plays.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((q) => [q.key, q])), lane = (key, more) => ({ steps: Array.from({ length: STEPS }, (_, s) => by.get(`s${s}${key}`)), kind: 'bar', ...more });
    return {
      length: STEPS, end: lengthOf(data), groups: [{ key: 'notes', label: 'Notes' }, { key: 'sound', label: 'Sound changes' }],
      lanes: [lane('type', { group: 'notes', label: 'Type', min: 0, max: 2, zero: 0, height: 28, names: STEP_TYPES, hint: 'Notes: plays them. Hold: the notes before go on. Random: a note within an octave of each' }),
        ...Array.from({ length: 6 }, (_, n) => lane(`n${n}`, { group: 'notes', label: `Note ${n + 1}`, min: -1, max: TOP, zero: -1, height: 36, input: 'note', octave: 0, parse: parseNote, show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name as the Medusa shows it; empty: none' })),
        ...Array.from({ length: LANES }, (_, l) => { const f = laneField(data, l); return lane(`l${l}`, { group: 'sound', label: `${f.group}: ${f.label}`, min: -1, max: f.max - f.min, zero: -1, height: 40,
          show: (v, i) => (v < 0 ? '' : text(f, v + f.min, data, start(i ?? 0) + COPY)),
          parse: (t) => { const x = String(t).trim(); if (!x || x === '-' || x === '.') return -1; if (f.options) { const o = f.options.find(([, n]) => n.toLowerCase() === x.toLowerCase()); return o ? o[0] - f.min : null; } const v = f.parse?.(x); return v == null ? null : v - f.min; }, hint: 'Empty: the step leaves it as it is' }); })],
    };
  },
};
