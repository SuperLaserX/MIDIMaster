// Yamaha reface DX (OS 1.30): the voice, its parameters and its 12 algorithms, as its own program and its own display
// give them. docs/devices/yamaha-reface-dx.md.

import * as R from './yamaha-reface-common.js';

const M = R.MODEL.DX;
export const MEMORIES = 32;
const listOf = (names) => names.map((l, i) => [i, l]);

export const COMMON = 38, OP = 28, SIZE = COMMON + 4 * OP; // the common block, then the four operators
export const NAME_LENGTH = 10;
export const opBase = (n) => COMMON + (n - 1) * OP; // n: 1-4
export const ALG = 16;
const signed = (v) => (v > 0 ? `+${v}` : String(v));

// mods: modulator > operator it moves | the carriers
export const ALGORITHMS = [
  '4>3 3>2 2>1 | 1', '3>2 4>2 2>1 | 1', '3>2 2>1 4>1 | 1', '4>2 4>3 2>1 3>1 | 1', '2>1 3>1 4>1 | 1', '4>3 3>2 | 1 2',
  '3>1 3>2 4>3 | 1 2', '2>1 4>3 | 1 3', '4>1 4>2 4>3 | 1 2 3', '4>2 4>3 | 1 2 3', '4>3 | 1 2 3', '| 1 2 3 4',
].map((s) => {
  const [m, c] = s.split('|').map((x) => x.trim());
  return { ops: 4, mods: m ? m.split(' ').map((p) => p.split('>').map(Number)) : [], carriers: c.split(' ').map(Number), fb: null };
});

export const LFO_WAVES = ['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'S&H 8', 'S&H'];
export const EFFECTS = ['Thru', 'Distortion', 'Touch wah', 'Chorus', 'Flanger', 'Phaser', 'Delay', 'Reverb'];
/** The two settings of each effect. */
export const EFFECT_SETTINGS = [null, ['Drive', 'Tone'], ['Sens', 'Rez'], ['Depth', 'Rate'], ['Depth', 'Rate'], ['Depth', 'Rate'], ['Depth', 'Time'], ['Depth', 'Time']];
export const PART_MODES = ['Poly', 'Mono full', 'Mono legato'];
const CURVES = ['-Linear', '-Exponential', '+Exponential', '+Linear'];
const OFF_ON = [[0, 'Off'], [1, 'On']];

/** Frequency: the ratio to the key, or the fixed frequency in Hz. */
export const ratioOf = (coarse, fine) => (coarse ? coarse + fine / 100 : 0.5 + fine * 0.005);
export const fixedOf = (coarse, fine) => 10 ** ((coarse >> 3) + fine / 100);
export const freqText = (fixed, coarse, fine) => { if (!fixed) return ratioOf(coarse, fine).toFixed(coarse ? 2 : 3); const hz = fixedOf(coarse, fine); return `${hz < 10 ? hz.toFixed(3) : hz < 100 ? hz.toFixed(2) : hz < 1000 ? hz.toFixed(1) : hz.toFixed(0)} Hz`; };

const p = (offset, key, group, label, more = {}) => ({ offset, key, group, label, min: 0, max: 127, section: 'common', ...more });
const effect = (n) => {
  const at = n === 1 ? 29 : 32, group = `Effect ${n}`;
  const setting = (i) => ({ dynamic: (d) => { const s = EFFECT_SETTINGS[d[at]]; return s ? { label: s[i] } : { hidden: true }; } });
  return [p(at, `fx${n}`, group, 'Type', { options: listOf(EFFECTS), max: 7 }), p(at + 1, `fx${n}a`, group, 'Setting 1', setting(0)), p(at + 2, `fx${n}b`, group, 'Setting 2', setting(1))];
};
const common = [
  p(ALG, 'algorithm', 'Algorithm', 'Algorithm', { max: 11, options: Array.from({ length: 12 }, (_, i) => [i, String(i + 1)]) }),
  p(12, 'transpose', 'Voice', 'Transpose', { min: 40, max: 88, format: (v) => signed(v - 64), help: 'Semitones' }),
  p(13, 'partMode', 'Voice', 'Poly / mono', { max: 2, options: listOf(PART_MODES), help: 'Mono full glides on every note, Mono legato only when notes overlap.' }),
  p(14, 'portamento', 'Voice', 'Portamento time', { dynamic: (d) => ({ hidden: d[13] === 0 }), help: 'Mono only.' }),
  p(15, 'bend', 'Voice', 'Pitch bend range', { min: 40, max: 88, format: (v) => signed(v - 64), help: 'Semitones; below 0 the lever works the other way.' }),
  p(17, 'lfoWave', 'LFO', 'Wave', { max: 6, options: listOf(LFO_WAVES) }),
  p(18, 'lfoSpeed', 'LFO', 'Speed'), p(19, 'lfoDelay', 'LFO', 'Delay'), p(20, 'pmd', 'LFO', 'Pitch depth', { help: 'How far the LFO moves the pitch of the operators with LFO pitch on.' }),
  ...[1, 2, 3, 4].map((i) => p(20 + i, `pr${i}`, 'Pitch EG', `Rate ${i}`)),
  ...[1, 2, 3, 4].map((i) => p(24 + i, `pl${i}`, 'Pitch EG', `Level ${i}`, { min: 16, max: 112, format: (v) => signed(v - 64) })),
  ...effect(1), ...effect(2),
];
function operator(n) {
  const b = opBase(n), k = (key) => `op${n}_${key}`, g = (name) => `OP${n} ${name}`;
  const q = (at, key, group, label, more) => p(b + at, k(key), g(group), label, { section: `op${n}`, ...more });
  const freq = (d) => freqText(d[b + 21], d[b + 22], d[b + 23]);
  return [
    q(0, 'on', 'Oscillator', 'Operator', { max: 1, options: OFF_ON }),
    q(21, 'mode', 'Oscillator', 'Frequency', { max: 1, options: [[0, 'Ratio'], [1, 'Fixed']] }),
    q(22, 'coarse', 'Oscillator', 'Coarse', { max: 31, dynamic: (d) => (d[b + 21] ? { min: 0, max: 31, format: (v) => ['1 Hz', '10 Hz', '100 Hz', '1000 Hz'][v >> 3], help: `Now ${freq(d)}. Four steps: each has eight positions that sound the same.` } : { min: 0, max: 31, format: (v) => (v ? String(v) : '0.5'), help: `Now ${freq(d)} times the pitch of the key.` }) }),
    q(23, 'fine', 'Oscillator', 'Fine', { max: 99, dynamic: (d) => ({ help: `Now ${freq(d)}${d[b + 21] ? '' : ' times the pitch of the key'}.` }) }),
    q(24, 'detune', 'Oscillator', 'Detune', { format: (v) => signed(v - 64) }),
    q(19, 'feedback', 'Oscillator', 'Feedback', { help: 'The operator moves itself: it turns the sine into the wave of Feedback type.' }),
    q(20, 'fbType', 'Oscillator', 'Feedback type', { max: 1, options: [[0, 'Saw'], [1, 'Square']], help: 'The unit shows saw as + and square as -.' }),
    ...[1, 2, 3, 4].map((i) => q(i, `r${i}`, 'EG', `Rate ${i}`)), ...[1, 2, 3, 4].map((i) => q(4 + i, `l${i}`, 'EG', `Level ${i}`)),
    q(18, 'level', 'Output', 'Level'), q(17, 'velocity', 'Output', 'Velocity sensitivity'),
    q(14, 'amd', 'Output', 'LFO level depth'), q(15, 'pmOn', 'Output', 'LFO pitch', { max: 1, options: OFF_ON }), q(16, 'pegOn', 'Output', 'Pitch EG', { max: 1, options: OFF_ON }),
    q(9, 'ksRate', 'Keyboard scaling', 'EG rate', { help: 'Higher keys play the EG faster.' }),
    q(10, 'ksLeft', 'Keyboard scaling', 'Left depth'), q(12, 'ksLeftCurve', 'Keyboard scaling', 'Left curve', { max: 3, options: listOf(CURVES) }),
    q(11, 'ksRight', 'Keyboard scaling', 'Right depth'), q(13, 'ksRightCurve', 'Keyboard scaling', 'Right curve', { max: 3, options: listOf(CURVES) }),
  ];
}
export const PARAMS = [...common, ...[1, 2, 3, 4].flatMap(operator)];

/** Where a stored byte belongs in a message: [the address of its block, its place in it]. */
export const placeOf = (offset) => (offset < COMMON ? [[0x30, 0, offset], offset] : [[0x31, Math.floor((offset - COMMON) / OP), (offset - COMMON) % OP], (offset - COMMON) % OP]);
const LIMITS = new Map(PARAMS.map((x) => [x.offset, [x.min ?? 0, x.max ?? 127]]));
for (let i = 0; i < NAME_LENGTH; i++) LIMITS.set(i, [32, 126]);
export const limitsOf = (offset) => LIMITS.get(offset) ?? null; // null: a spare byte

/** The unit drops a whole stored voice when one value is out of its range: every value is put into it. */
export function legal(d) {
  for (let o = 0; o < SIZE; o++) if (!LIMITS.has(o)) d[o] = 0; // spare bytes: the unit keeps 0
  for (const [o, [lo, hi]] of LIMITS) d[o] = o < NAME_LENGTH && (d[o] < lo || d[o] > hi) ? 32 : Math.max(lo, Math.min(hi, d[o]));
  return d;
}

/** The start voice of the unit: one sine wave. */
export function init(name = 'Init Voice') {
  const d = new Uint8Array(SIZE);
  setName(d, name);
  d.set([64, 0, 0, 66, 0, 0, 64, 0, 0, 64, 64, 64, 64, 64, 64, 64, 64, 0, 64, 64, 0, 64, 64], 12);
  for (let n = 1; n <= 4; n++) d.set([1, 127, 127, 127, 100, 127, 127, 127, 0, 0, 0, 0, 0, 3, 0, 1, 1, 0, n === 1 ? 100 : 0, 0, 0, 0, 1, 0, 64], opBase(n));
  return d;
}
export const nameOf = (d) => String.fromCharCode(...d.slice(0, NAME_LENGTH)).trimEnd();
export function setName(d, name) { for (let i = 0; i < NAME_LENGTH; i++) { const c = String(name ?? '').charCodeAt(i); d[i] = c >= 32 && c <= 126 ? c : 32; } return d; }

// ------------------------------------------------------------------ messages
export const takes = (m) => {
  if (m.model !== M) return null;
  if (m.at[0] === 0x30 && m.at[1] === 0 && m.at[2] < COMMON) return m.at[2];
  if (m.at[0] === 0x31 && m.at[1] < 4 && m.at[2] < OP) return COMMON + m.at[1] * OP + m.at[2];
  return null;
};
export const voiceOf = (msgs) => { const r = R.apply(msgs, init(), takes); return r.count ? legal(r.data) : null; };
const blocks = (d) => [[[0x30, 0, 0], Array.from(d.slice(0, COMMON))], ...[0, 1, 2, 3].map((n) => [[0x31, n, 0], Array.from(d.slice(COMMON + n * OP, COMMON + (n + 1) * OP))])];
/** A whole voice: into the edit buffer, or into memory n (0-31). */
export const voiceMessages = (d, ctx, n = null) => R.wrap(M, n === null ? R.EDIT : [0, n], blocks(legal(Uint8Array.from(d))), ctx);

// the panel's control changes (MIDI control on); the algorithm's steps are the unit's own
const ALG_FROM = [0, 12, 22, 33, 43, 54, 65, 75, 86, 96, 107, 117];
const OP_CC = [[18, 85, 0], [19, 86, 0], [20, 87, 64], [21, 88, 64], [22, 89, 0], [23, 90, 0]]; // place, control change of operator 1, first value that means On
const CC = new Map([1, 2, 3, 4].flatMap((n) => OP_CC.map(([o, cc, half], i) => [n === 1 ? cc : 102 + (n - 2) * 6 + i, { offset: opBase(n) + o, half }])));
export function takeController(raw, d) {
  const [, cc, x] = raw;
  let offset, v;
  if (cc === 80) { offset = ALG; v = ALG_FROM.filter((f) => x >= f).length - 1; } else {
    const c = CC.get(cc);
    if (!c) return false;
    offset = c.offset; v = c.half ? Number(x >= c.half) : Math.min(x, limitsOf(offset)[1]);
  }
  if (d[offset] === v) return false;
  d[offset] = v;
  return true;
}
