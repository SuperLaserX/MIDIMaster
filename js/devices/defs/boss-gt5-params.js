// Boss GT-5 guitar effects processor: the parameters of a patch, of the quick settings and of the system settings, as its OS 1.07
// shows and takes them (docs/devices/boss-gt5.md). A patch is its six SysEx blocks one after the other, one byte per value up to
// 127, wider values as two 7-bit bytes, high first. A place is written 0xbnn: block b, byte nn (in block 3 the last of the
// eight assigns runs on into block 4).

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam, clampParam } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';

export const MODEL = [0x00, 0x04];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);

// ------------------------------------------------------------------ blocks
const SIZES = [24, 128, 48, 128, 14, 12];
export const BLOCKS = SIZES.map((size, i) => ({ index: i, size, offset: SIZES.slice(0, i).reduce((a, b) => a + b, 0) }));
export const SIZE = 354;
/** Offset in the patch of the place 0xbnn. */
export const at = (x) => BLOCKS[x >> 8].offset + (x & 127);
const placeOf = (offset) => { const b = BLOCKS.findLast((x) => x.offset <= offset); return b.index * 128 + offset - b.offset; };
const TOP = 2 ** 21;
export const LIVE = 11 * TOP, TEMP = 10 * TOP, USER = 7 * TOP; // one parameter; the patch being played; the user patches
/** One change, heard at once: one parameter a message. The OS takes none for pedals and assigns: it writes them over the sounds. */
export const change = (ctx, d, offset, size) => dt1(MODEL, ctx?.deviceId ?? 0, intToAddr(LIVE + placeOf(offset)), Array.from(d.slice(offset, offset + size)));

// ------------------------------------------------------------------ texts
const list = (...t) => t.map((x, i) => [i, x]);
const ONOFF = list('Off', 'On');
const CC = [...range(31, 1), ...range(32, 64)].map((n) => `MIDI CTL#${n}`);
const number = (t) => { const m = /[-+]?\d+(\.\d+)?/.exec(String(t).replace(/\s+/g, '')); return m ? Number(m[0]) : NaN; };
/** A number with a unit: shown = stored * step + add. */
const num = (min, max, { step = 1, add = 0, unit = '', plus = false, digits = 0 } = {}) => ({
  min, max,
  format: (v) => { const n = v * step + add; return `${plus && n > 0 ? '+' : ''}${n.toFixed(digits)}${unit}`; },
  parse: (t) => { const n = number(t); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round((n - add) / step))) : undefined; },
});
const level = num(0, 100), level120 = num(0, 120), tone = num(0, 100, { add: -50, plus: true }), gain = num(0, 40, { add: -20, unit: 'dB', plus: true }), ms = (n) => num(0, n, { unit: 'ms' });
const balance = { min: 0, max: 100, format: (v) => `L${100 - v} R${v}`, parse: (t) => { const m = /R\s*(\d+)/i.exec(String(t)), l = /L\s*(\d+)/i.exec(String(t)); return m ? Math.min(100, Number(m[1])) : l ? Math.max(0, 100 - Number(l[1])) : undefined; } };
export const LOW_CUT = list('55.0Hz', '110Hz', '165Hz', '200Hz', '280Hz', '340Hz', '400Hz', '500Hz', '630Hz', '800Hz');
export const HIGH_CUT = list('700Hz', '1.00kHz', '1.40kHz', '2.00kHz', '3.00kHz', '4.00kHz', '6.00kHz', '8.00kHz', '11.0kHz', 'Flat');
export const FREQ = list('100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz', '5.00kHz', '6.30kHz', '8.00kHz', '10.0kHz');
export const Q = list('0.5', '1', '2', '4', '8', '16');
const STEPS = ['2nd', '3rd', '4th', '5th', '6th', '7th'];
export const HARM = list('-2oct', ...range(6, 9).toReversed().map((n) => `-${n}th`), '-1oct', ...STEPS.toReversed().map((s) => `-${s}`), 'Tonic', ...STEPS.map((s) => `+${s}`), '+1oct', ...range(6, 9).map((n) => `+${n}th`), '+2oct');
export const NOTES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const KEYS = list('C (Am)', 'D♭ (B♭m)', 'D (Bm)', 'E♭ (Cm)', 'E (C#m)', 'F (Dm)', 'G♭ (D#m)', 'G (Em)', 'A♭ (Fm)', 'A (F#m)', 'B♭ (Gm)', 'B (G#m)');
const VOWELS = list('a', 'e', 'i', 'o', 'u');
export const MODS = ['HR', 'FL', 'PH', 'SEQ', 'SDD', 'HU', 'RM', 'VB', 'AC', 'SYN'];
const MOD_NAMES = ['HR: Harmonist', 'FL: Flanger', 'PH: Phaser', 'SEQ: Sub Equalizer', 'SDD: Short Delay', 'HU: Humanizer', 'RM: Ring Modulator', 'VB: Vibrato', 'AC: AC.Guitar Sim.', 'SYN: Guitar Synth'];

// ------------------------------------------------------------------ effects
/** The fifteen places of the chain, by the unit's numbers: short name, name, key, the parameter saying which kind it is. */
export const EFFECTS = [
  ['FB', 'Feedbacker / Slow Gear', 'fb', 'fb_100'], ['CS', 'Compressor / Limiter', 'cs', 'cs_109'], ['WAH', 'Wah', 'wah', 'wah_112'], ['LP', 'Loop', 'lp', null], ['OD', 'Overdrive / Distortion', 'od', 'od_11e'],
  ['PRE', 'Preamp', 'pre', 'pre_123'], ['SP', 'SP Simulator', 'sp', 'sp_12c'], ['EQ', 'Equalizer', 'eq', null], ['MOD', 'Modulation', 'mod', 'mod_139'], ['DD', 'Delay', 'dd', 'dd_20d'],
  ['CE', 'Chorus', 'ce', 'ce_219'], ['PN', 'Tremolo / Pan', 'pn', 'pn_21f'], ['RV', 'Reverb', 'rv', 'rv_224'], ['NS', 'Noise Suppressor', 'ns', null], ['FV', 'Foot Volume', 'fv', null],
].map(([name, label, key, kind], n) => ({ n, name, label, key, kind }));
const flagByte = (n) => 3 - (n >> 2);
/** Foot Volume has no switch. */
export const isOn = (d, e) => e.n > 13 || !!(d[flagByte(e.n)] & (1 << (e.n & 3)));
export const CHAIN = 8, PLACES = 15, PLAIN = [0, 1, 2, 3, 4, 5, 6, 7, 13, 14, 8, 9, 10, 11, 12];
/** The chain with every effect once; an unusable one becomes the factory's order. */
export function chainOf(d) { const c = Array.from(d.slice(CHAIN, CHAIN + PLACES)); return new Set(c).size === PLACES && c.every((x) => x < PLACES) ? c : [...PLAIN]; }
/** Each message takes one effect out and puts it at a place: in order from the input, the whole chain is right whatever it was. */
export const chainMessages = (ctx, d) => chainOf(d).map((e, i) => dt1(MODEL, ctx?.deviceId ?? 0, intToAddr(LIVE + CHAIN + i), [e]));

const params = [], add = (p) => { params.push(p); return p; };
const G = (d) => (x) => d[at(x)];
/** Rows of one effect: [place, label, values, extra]. */
function effect(key, section, group, rows) {
  for (const [x, label, v, extra = {}] of rows) {
    const { when, wide, ...more } = extra, o = at(x), values = Array.isArray(v) ? { options: v, control: v === ONOFF ? 'switch' : 'list' } : v;
    const word = wide ? { size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, n) => { d[o] = n >> 7; d[o + 1] = n & 127; } } : {};
    const p = { key: `${key}_${x.toString(16)}`, label, section, group: more.group ?? group, offset: o, ...word, ...values, ...more };
    const inner = p.dynamic;
    if (when) p.dynamic = (d, ctx) => (when(G(d)) ? inner?.(d, ctx) ?? {} : { hidden: true });
    p.send ??= (_v, ctx, d) => change(ctx, d, o, wide ? 2 : 1);
    add(p);
  }
}
const kinds = (...names) => ({ options: list(...names), control: 'list', relayout: true });
const is = (x, ...v) => ({ when: (g) => v.includes(g(x)) });
/** The switch of effect n: one bit of the four bytes that go in one message. */
const onOff = (key, section, group, n) => add({ key: `${key}_on`, label: 'Effect', section, group, offset: flagByte(n), options: ONOFF, control: 'switch', relayout: true, get: (d) => (d[flagByte(n)] >> (n & 3)) & 1, set: (d, v) => { d[flagByte(n)] = (d[flagByte(n)] & ~(1 << (n & 3))) | (v << (n & 3)); }, send: (_v, ctx, d) => change(ctx, d, 0, 4) });

range(PLACES).forEach((i) => add({
  key: `chain${i + 1}`, label: String(i + 1), section: 'patch', group: 'Effect Chain', offset: CHAIN + i, options: EFFECTS.map((e) => [e.n, `${e.name}: ${e.label}`]), control: 'list', relayout: true, generator: false,
  help: 'The effect at this place, from the input. The one that was here takes the other\'s place',
  get: (d) => chainOf(d)[i], set: (d, v) => { const c = chainOf(d), was = c[i], j = c.indexOf(v); if (j >= 0) { c[j] = was; c[i] = v; } d.set(c, CHAIN); }, send: (_v, ctx, d) => chainMessages(ctx, d),
}));
effect('master', 'patch', 'Levels', [[0x22b, 'Master Level', level], [0x22e, 'Foot Volume', level, { help: 'Level of the foot volume (FV in the chain). The expression pedal usually moves it' }]]);

onOff('fb', 'drive', 'Feedbacker / Slow Gear', 0);
effect('fb', 'drive', 'Feedbacker / Slow Gear', [[0x100, 'FX Select', kinds('FB: Feedbacker', 'SG: Slow Gear')], [0x101, 'Rise Time', level, is(0x100, 0)], [0x102, 'Rise Time, octave', level, { ...is(0x100, 0), help: 'Of the feedback an octave up' }], [0x103, 'F.B.Level', level, is(0x100, 0)], [0x104, 'F.B.Level, octave', level, is(0x100, 0)], [0x105, 'Vib Rate', level, is(0x100, 0)], [0x106, 'Vib Depth', level, is(0x100, 0)], [0x107, 'Sens', level, is(0x100, 1)], [0x108, 'Rise Time', level, is(0x100, 1)]]);
onOff('cs', 'drive', 'Compressor / Limiter', 1);
effect('cs', 'drive', 'Compressor / Limiter', [[0x109, 'FX Select', kinds('CS: Compressor', 'LM: Limiter')], [0x10a, 'Sustain', level, is(0x109, 0)], [0x10b, 'Attack', level, is(0x109, 0)], [0x10c, 'Tone', tone, is(0x109, 0)], [0x10d, 'Level', level, is(0x109, 0)], [0x10e, 'Threshold', level, is(0x109, 1)], [0x10f, 'Release', level, is(0x109, 1)], [0x110, 'Tone', tone, is(0x109, 1)], [0x111, 'Level', level, is(0x109, 1)]]);
onOff('wah', 'drive', 'Wah', 2);
effect('wah', 'drive', 'Wah', [[0x112, 'FX Select', kinds('WAH: Pedal Wah', 'AW: Auto Wah')], [0x113, 'Pedal', level, is(0x112, 0)], [0x114, 'Level', level, is(0x112, 0)], [0x115, 'Mode', list('LPF', 'BPF'), is(0x112, 1)], [0x116, 'Polarity', list('Down', 'Up'), is(0x112, 1)], [0x117, 'Sens', level, is(0x112, 1)], [0x118, 'Freq', level, is(0x112, 1)], [0x119, 'Peak', level, is(0x112, 1)], [0x11a, 'Rate', level, is(0x112, 1)], [0x11b, 'Depth', level, is(0x112, 1)], [0x11c, 'Level', level, is(0x112, 1)]]);
onOff('lp', 'drive', 'Loop', 3);
effect('lp', 'drive', 'Loop', [[0x11d, 'Send Level', level]]);
onOff('od', 'drive', 'Overdrive / Distortion', 4);
effect('od', 'drive', 'Overdrive / Distortion', [[0x11e, 'Type', list('Natural OD', 'Vintage OD', 'Turbo OD', 'Blues', 'Crunch', 'Distortion1', 'Distortion2', 'Grunge', 'Metal1', 'Metal2', 'Fuzz', 'Custom OD1', 'Custom OD2'), { help: 'Custom OD1 and OD2 are made on the System page' }], [0x11f, 'Drive', level], [0x120, 'Bass', tone], [0x121, 'Treble', tone], [0x122, 'Level', level]]);
onOff('pre', 'drive', 'Preamp', 5);
effect('pre', 'drive', 'Preamp', [[0x123, 'Type', kinds('JC-120', 'Clean TWIN', 'Crunch', 'MATCH Drive', 'VOXY Drive', 'Blues', 'BG Lead', 'MS1959(I)', 'MS1959(Ⅱ)', 'MS1959(I+Ⅱ)', 'SLDN Lead', 'Metal 5150', 'Metal Drive', 'Custom PRE1', 'Custom PRE2'), { help: 'Custom PRE1 and PRE2 are made on the System page' }], [0x124, 'Volume', level], [0x125, 'Bass', level], [0x126, 'Middle', level], [0x127, 'Treble', level], [0x128, 'Presence', level], [0x129, 'Master', level], [0x12a, 'Bright', ONOFF], [0x12b, 'Gain', list('Low', 'Middle', 'High')]]);
onOff('sp', 'drive', 'SP Simulator', 6);
effect('sp', 'drive', 'SP Simulator', [[0x12c, 'Type', list('Small', 'Middle', 'JC-120', 'TWIN on', 'TWIN off', 'MATCH on', 'MATCH off', 'VOXY on', 'VOXY off', 'BG Stack on', 'BG Stackoff', 'MS Stack on', 'MS Stackoff', 'Metal Stack'), { help: 'on: the microphone in front of the middle of the cone; off: beside it' }], [0x12d, 'Mic Set.', list('Center', ...range(10, 1).map((n) => `${n}cm`)), { help: 'How far the microphone is from the middle' }], [0x12e, 'Mic Level', level], [0x12f, 'Direct Level', level]]);
const EQ_ROWS = (x, when) => [['Low EQ', gain], ['Lo-Mid f', FREQ], ['Lo-Mid Q', Q], ['Lo-Mid EQ', gain], ['Hi-Mid f', FREQ], ['Hi-Mid Q', Q], ['Hi-Mid EQ', gain], ['High EQ', gain], ['Level', gain]].map(([label, v], i) => [x + i, label, v, { ...when }]);
onOff('eq', 'drive', 'Equalizer', 7);
effect('eq', 'drive', 'Equalizer', EQ_ROWS(0x130));
onOff('ns', 'drive', 'Noise Suppressor', 13);
effect('ns', 'drive', 'Noise Suppressor', [[0x22c, 'Threshold', level], [0x22d, 'Release', level]]);

// ------------------------------------------------------------------ modulation
const K = 0x139, mod = (k, f = () => true) => ({ when: (g) => g(K) === k && f(g) }), HARMONY = 4;
const voices = (g) => g(0x13a) > 0;
const PITCH = num(0, 48, { add: -24, plus: true }), FINE = num(0, 100, { add: -50, plus: true });
const hr = (v, base, on) => {
  const [m, pitch, fine, scale, harm] = base, own = (f) => mod(0, (g) => on(g) && f(g)), harmony = (g) => g(m) === HARMONY, group = `HR${v}`;
  return [
    [m, 'Mode', kinds('Fast', 'Medium', 'Slow', 'Mono', 'Harmony'), { ...own(() => true), group, help: 'Fast to Slow take chords; Mono and Harmony single notes' }],
    [pitch, 'Pitch', PITCH, { ...own((g) => !harmony(g)), group, help: 'Semitones' }], [fine, 'Fine', FINE, { ...own((g) => !harmony(g)), group }],
    [scale, 'Scale', kinds('Preset', 'User'), { ...own(harmony), group, help: 'User: the scales of the System page' }],
    [harm, 'Harm.', HARM, { ...own(harmony), group, dynamic: (d) => (d[at(scale)] ? { options: list(...range(29, 1).map((n) => `User${n}`)) } : { options: HARM }) }],
  ];
};
onOff('mod', 'mod', 'Modulation', 8);
effect('mod', 'mod', 'Modulation', [[K, 'FX Select', kinds(...MOD_NAMES)],
  [0x13a, 'Voice', kinds('1-Voice', '2-Mono', '2-Stereo'), mod(0)], [0x14d, 'Key', KEYS, mod(0, (g) => g(0x13b) === HARMONY || (voices(g) && g(0x144) === HARMONY))], [0x14e, 'Direct Level', level, mod(0)],
  ...hr(1, [0x13b, 0x13c, 0x13d, 0x13e, 0x13f], () => true), [0x140, 'PreDly', ms(300), { ...mod(0), wide: true, group: 'HR1' }], [0x142, 'Feedback', level, { ...mod(0), group: 'HR1' }], [0x143, 'Level', level, { ...mod(0), group: 'HR1' }],
  ...hr(2, [0x144, 0x145, 0x146, 0x147, 0x148], voices), [0x14a, 'PreDly', ms(300), { ...mod(0, voices), wide: true, group: 'HR2' }], [0x14c, 'Level', level, { ...mod(0, voices), group: 'HR2' }],
  ...['Rate', 'Depth', 'Manual', 'Resonance', 'Separation'].map((t, i) => [0x14f + i, t, level, mod(1)]),
  [0x154, 'Type', list('4 Stage', '8 Stage', '12 Stage', 'Bi-Phase'), mod(2)], ...['Rate', 'Depth', 'Manual', 'Resonance'].map((t, i) => [0x155 + i, t, level, mod(2)]), [0x159, 'Step', ONOFF, { ...mod(2), relayout: true }], [0x15a, 'Step Rate', level, mod(2, (g) => g(0x159) === 1)],
  ...EQ_ROWS(0x15b, mod(3)),
  [0x164, 'DlyTime', ms(400), { ...mod(4), wide: true }], [0x166, 'Feedback', level, mod(4)], [0x167, 'Effect Level', level120, mod(4)],
  [0x168, 'Mode', kinds('Picking', 'Auto', 'Random'), { ...mod(5), help: 'Picking: each note starts the vowels. Auto: they change by themselves' }], [0x169, 'Vowel 1', VOWELS, mod(5, (g) => g(0x168) < 2)], [0x16a, 'Vowel 2', VOWELS, mod(5, (g) => g(0x168) < 2)], [0x16b, 'Sens', level, mod(5, (g) => g(0x168) === 0)], [0x16c, 'Rate', level, mod(5)], [0x16d, 'Depth', level, mod(5)], [0x16e, 'Manual', level, { ...mod(5, (g) => g(0x168) === 1), help: 'Where one vowel turns into the other' }], [0x16f, 'Level', level, mod(5)],
  [0x170, 'Mode', list('Normal', 'Intelligent'), { ...mod(6), help: 'Intelligent: follows the note played' }], [0x171, 'Freq', level, mod(6)], [0x172, 'Effect Level', level, mod(6)], [0x173, 'Direct Level', level, mod(6)],
  [0x174, 'Rate', level, mod(7)], [0x175, 'Depth', level, mod(7)], [0x176, 'Trigger', ONOFF, { ...mod(7), help: 'On: the vibrato starts' }], [0x177, 'Rise Time', level, mod(7)],
  [0x178, 'Top', level, mod(8)], [0x179, 'Body', level, mod(8)], [0x17a, 'Level', level, mod(8)],
  [0x17b, 'Sens', level, mod(9)], [0x17c, 'Wave', kinds('Square', 'Saw', 'Brass', 'Bow'), mod(9)], [0x17d, 'Chromatic', ONOFF, { ...mod(9, (g) => g(0x17c) < 2), help: 'On: the pitch moves in semitones' }], [0x17e, 'Octave Shift', list('0', '-1', '-2'), mod(9, (g) => g(0x17c) < 2)],
  [0x17f, 'PWM Rate', level, mod(9, (g) => g(0x17c) === 0)], [0x200, 'PWM Depth', level, mod(9, (g) => g(0x17c) === 0)], [0x201, 'Cutoff Freq', level, mod(9)], [0x202, 'Resonance', level, mod(9)], [0x203, 'FLT.Sens', level, mod(9)], [0x204, 'FLT.Decay', level, mod(9)], [0x205, 'FLT.Depth', num(0, 100, { step: 2, add: -100, plus: true }), mod(9)],
  [0x206, 'Attack', { min: 0, max: 101, format: (v) => (v ? String(v - 1) : 'Decay'), parse: (t) => (/decay/i.test(t) ? 0 : Number.isFinite(number(t)) ? Math.max(1, Math.min(101, Math.round(number(t)) + 1)) : undefined) }, mod(9)], [0x207, 'Release', level, mod(9)], [0x208, 'Velocity', level, mod(9)], [0x209, 'Hold', ONOFF, mod(9, (g) => g(0x17c) < 2)], [0x20a, 'Synth Level', level, mod(9)], [0x20b, 'Direct Level', level, mod(9)],
]);

// ------------------------------------------------------------------ delay, chorus, tremolo / pan, reverb
const tempo = (g) => g(0x20c) === 1, type = (...v) => (g) => v.includes(g(0x20d));
export const INTERVALS = list('1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1.0', '1.5', '2.0', '3.0', '4.0');
onOff('dd', 'space', 'Delay', 9);
effect('dd', 'space', 'Delay', [[0x20c, 'Mode', kinds('Normal Dly', 'Tempo Dly'), { help: 'Tempo Dly: the time follows a tempo tapped with a pedal' }], [0x20d, 'Type', kinds('Single', 'Tap', 'Reverse', 'Sound On S.')], [0x20e, 'DlyTime', ms(1800), { wide: true, when: (g) => !tempo(g), help: 'The unit takes most of a second to change it' }], [0x210, 'Interval', INTERVALS.map(([v, t]) => [v, `♩ × ${t}`]), { when: tempo }],
  [0x211, 'Tap Time', num(0, 100, { unit: '%' }), { when: type(1) }], [0x212, 'Feedback', level, { when: type(0, 1, 2) }], [0x213, 'Hold', ONOFF, { when: type(0, 1, 2) }], [0x214, 'Record', ONOFF, { when: type(3) }], [0x215, 'Smooth', ONOFF, { when: type(0, 1) }], [0x216, 'High Cut', HIGH_CUT], [0x217, 'Effect Level', level120], [0x218, 'Direct Level', level]]);
onOff('ce', 'space', 'Chorus', 10);
effect('ce', 'space', 'Chorus', [[0x219, 'Mode', list('Mono', 'Stereo')], [0x21a, 'Rate', level], [0x21b, 'Depth', level], [0x21c, 'Pre Delay', num(0, 80, { step: 0.5, unit: 'ms', digits: 1 })], [0x21d, 'High Cut', HIGH_CUT], [0x21e, 'Effect Level', level]]);
onOff('pn', 'space', 'Tremolo / Pan', 11);
effect('pn', 'space', 'Tremolo / Pan', [[0x21f, 'Mode', list('Tremolo', 'Pan')], [0x220, 'Mod Wave', list('Square', 'Tri')], [0x221, 'Rate', level], [0x222, 'Depth', level], [0x223, 'Balance', balance]]);
onOff('rv', 'space', 'Reverb', 12);
effect('rv', 'space', 'Reverb', [[0x224, 'Type', list('Room 1', 'Room 2', 'Hall 1', 'Hall 2', 'Plate')], [0x225, 'Rev Time', num(0, 99, { step: 0.1, add: 0.1, unit: 's', digits: 1 })], [0x226, 'Pre Delay', ms(100)], [0x227, 'Low Cut', LOW_CUT], [0x228, 'High Cut', HIGH_CUT], [0x229, 'Density', num(0, 10)], [0x22a, 'Effect Level', level]]);

// ------------------------------------------------------------------ pedals and assigns
const byKey = new Map(params.map((p) => [p.key, p]));
const TEXT = { fb: 'FB', cs: 'CS', wah: 'WAH', lp: 'LP', od: 'OD', pre: 'PRE', sp: 'SP', eq: 'EQ', dd: 'DD', ce: 'CE', pn: 'PN', rv: 'RV' };
/** What a pedal or controller can change, by the unit's own numbers: [text, the parameter whose values it takes]. */
export const TARGETS = [];
const targets = (key, prefix, ...rows) => rows.forEach(([x, text]) => { const k = x === 'on' ? null : `${key}_${x.toString(16)}`; TARGETS.push([`${prefix ?? TEXT[key]}: ${text ?? (k ? byKey.get(k).label : 'On/Off')}`, k]); });
targets('fb', null, ['on'], [0x103], [0x104], [0x105], [0x106]); targets('fb', 'SG', ['on']); targets('cs', null, ['on'], [0x10d]); targets('cs', 'LM', ['on'], [0x111]); targets('wah', null, ['on'], [0x113], [0x114]); targets('wah', 'AW', ['on'], [0x118], [0x11a], [0x11b], [0x11c]);
targets('lp', null, ['on'], [0x11d]); targets('od', null, ['on'], [0x11e], [0x11f], [0x120], [0x121], [0x122]); targets('pre', null, ['on'], ...range(9).map((i) => [0x123 + i])); targets('sp', null, ['on'], [0x12c]); targets('eq', null, ['on'], [0x130], [0x133], [0x136], [0x137], [0x138]);
targets('mod', 'HR', ['on'], [0x13c, 'HR1 Pitch'], [0x13f, 'HR1 Harm.'], [0x143, 'HR1 Level'], [0x145, 'HR2 Pitch'], [0x148, 'HR2 Harm.'], [0x14c, 'HR2 Level'], [0x14d], [0x14e, 'DIR Level']); targets('mod', 'FL', ['on'], ...range(5).map((i) => [0x14f + i])); targets('mod', 'PH', ['on'], ...range(6).map((i) => [0x155 + i])); targets('mod', 'SEQ', ['on'], [0x15b], [0x15e], [0x161], [0x162], [0x163]);
targets('mod', 'SDD', ['on'], [0x166], [0x167, 'E.Level']); targets('mod', 'HU', ['on'], [0x169], [0x16a], [0x16c], [0x16d], [0x16e], [0x16f]); targets('mod', 'RM', ['on'], [0x171], [0x172, 'E.Level'], [0x173, 'D.Level']); targets('mod', 'VB', ['on'], [0x174], [0x175], [0x176]); targets('mod', 'AC', ['on'], [0x178], [0x179], [0x17a]);
targets('mod', 'SYN', ['on'], [0x201], [0x202], [0x209], [0x20a, 'Syn.Level'], [0x20b, 'D.Level']); targets('dd', null, ['on'], [0x20e], ['on', 'Tempo In'], [0x212], [0x213], [0x214], [0x217, 'E.Level'], [0x218, 'D.Level']); targets('ce', null, ['on'], [0x21a], [0x21b], [0x21e, 'E.Level']); targets('pn', null, ['on'], [0x221], [0x222], [0x223]); targets('rv', null, ['on'], [0x225], [0x22a, 'E.Level']);
TARGETS.push(['Master Level', 'master_22b'], ['NS: On/Off', null], ['FV: Level', 'master_22e'], ['MANUAL On/Off', null], ['TUNER On/Off', null], ['MIDI Start/Stop', null, 'Start'], ['MMC Play/Stop', null, 'Play']);
const SWITCHED = (on) => ({ min: 0, max: 1, options: on ? list('Stop', on) : ONOFF });
/** The values of a target: range and texts of the parameter it changes. */
export function targetValues(t) {
  const [, key, on] = TARGETS[t] ?? []; if (!key) return SWITCHED(on);
  const p = byKey.get(key), options = p.options;
  return options ? { min: 0, max: options.length - 1, options, format: undefined, parse: undefined } : { min: p.min, max: p.max, format: p.format, parse: p.parse, options: undefined };
}
export const SOURCES = list('EXP PEDAL', 'CTL PEDAL', 'EXP/CTL 1 JACK', 'EXP/CTL 2 JACK', 'Internal PEDAL', 'Wave PEDAL', 'MIDI Velocity', 'MIDI Pitch Bend', ...CC);
export const TRIGGERS = list('PatchChange', 'EXP PEDAL-L', 'EXP PEDAL-M', 'EXP PEDAL-H', 'CTL PEDAL', 'EXP/CTL 1', 'EXP/CTL 2', 'MIDI Velo', 'MIDI P.B.', ...CC);
const effectOf = (t) => (TARGETS[t][0].includes(':') ? TARGETS[t][0].split(':')[0] : 'Unit');
const GROUPS = [...new Set(TARGETS.map((_, t) => effectOf(t)))], members = GROUPS.map((g) => TARGETS.map((_, t) => t).filter((t) => effectOf(t) === g));
/** One control: x its place (target, min, max), more its own rows. */
function control(key, group, o, flag, rows) {
  // no send: the OS takes these only as part of a whole patch, while MIDI Bulk Load is shown (send in boss-gt5.js)
  const base = { section: 'control', group, generator: false }, targetOf = (d) => Math.min(125, d[o]), word = (n) => ({ offset: o + n, size: 2, get: (d) => d[o + n] * 128 + d[o + n + 1], set: (d, v) => { d[o + n] = v >> 7; d[o + n + 1] = v & 127; } });
  const setTarget = (d, t) => { if (targetOf(d) === t) return; d[o] = t; const v = targetValues(t); word(2).set(d, v.min); word(4).set(d, v.max); };
  const ends = (d) => { const v = targetValues(targetOf(d)); return { ...v, control: v.options ? 'list' : v.max > 400 ? 'number' : undefined }; };
  add({ ...base, key: `${key}_on`, label: 'On', offset: flag[0], options: ONOFF, control: 'switch', relayout: true, get: (d) => (d[flag[0]] >> flag[1]) & 1, set: (d, v) => { d[flag[0]] = (d[flag[0]] & ~(1 << flag[1])) | (v << flag[1]); }, send: (_v, ctx, d) => change(ctx, d, 4, 4) });
  add({ ...base, key: `${key}_group`, label: 'Changes', offset: o, options: GROUPS.map((g, i) => [i, g]), control: 'list', relayout: true, get: (d) => GROUPS.indexOf(effectOf(targetOf(d))), set: (d, g) => { if (GROUPS.indexOf(effectOf(targetOf(d))) !== g) setTarget(d, members[g][0]); } });
  add({ ...base, key: `${key}_target`, label: 'Target', offset: o, options: TARGETS.map((t, i) => [i, t[0]]), control: 'list', relayout: true, get: targetOf, set: setTarget, dynamic: (d) => ({ options: members[GROUPS.indexOf(effectOf(targetOf(d)))].map((t) => [t, TARGETS[t][0].replace(/^.*?: /, '')]) }) });
  add({ ...base, key: `${key}_min`, label: 'Min', ...word(2), min: 0, max: 1800, help: 'The value when the control is at its lowest or off', dynamic: ends });
  add({ ...base, key: `${key}_max`, label: 'Max', ...word(4), min: 0, max: 1800, help: 'The value when the control is at its highest or on. Below Min: it works the other way round', dynamic: ends });
  for (const [n, k, label, v, extra = {}] of rows) add({ ...base, key: `${key}_${k}`, label, offset: o + n, ...(Array.isArray(v) ? { options: v, control: 'list' } : v), ...extra });
}
const MODE = list('Normal', 'Toggle'), MODE_HELP = 'Normal: on while the pedal is pressed. Toggle: each press changes over';
export const EXP = at(0x300), CTL = at(0x306), ASSIGN = at(0x30e), ASSIGNS = 8;
control('exp', 'EXP PEDAL', EXP, [7, 0], []);
control('ctl', 'CTL PEDAL', CTL, [7, 1], [[7, 'mode', 'Mode', MODE, { help: MODE_HELP }]]);
for (let n = 0; n < ASSIGNS; n++) {
  const o = ASSIGN + 16 * n, when = (f) => ({ dynamic: (d) => (f(d[o + 6]) ? {} : { hidden: true }) }), internal = when((s) => s === 4), wave = when((s) => s === 5);
  // the unit keeps Lo below Hi
  const travel = (x, other, limit) => ({ get: (d) => d[o + x], set: (d, v) => { d[o + x] = v; d[o + other] = limit(d[o + other], v); }, relayout: true, help: 'The part of the control\'s travel that is used' });
  control(`as${n + 1}`, `ASSIGN ${n + 1}`, o, n < 4 ? [5, n] : [4, n - 4], [
    [6, 'source', 'Source', SOURCES, { relayout: true, help: 'Internal PEDAL moves once from Min to Max when it is triggered, Wave PEDAL moves to and fro all the time' }], [7, 'mode', 'Mode', MODE, { help: MODE_HELP }],
    [8, 'lo', 'Act.Range Lo', num(0, 126), travel(8, 9, (hi, v) => Math.max(hi, v + 1))], [9, 'hi', 'Act.Range Hi', num(1, 127), travel(9, 8, (lo, v) => Math.min(lo, v - 1))],
    [10, 'trig', 'Trig', TRIGGERS, { ...internal, help: 'What starts the internal pedal' }], [11, 'time', 'Time', level, internal], [12, 'curve', 'Curve', list('Linear', 'Slow Rise', 'Fast Rise'), internal], [13, 'rate', 'Rate', level, wave], [14, 'wave', 'Waveform', list('SAW', 'TRI', 'SIN'), wave],
  ]);
}
export const PARAMS = params;
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'drive', label: 'Drive and tone' }, { key: 'mod', label: 'Modulation' }, { key: 'space', label: 'Delay, reverb' }, { key: 'control', label: 'Pedals, assigns' }];
/** Bytes with no setting: always sent back as they were read. */
export const SPARE = [6, 23, at(0x149), at(0x22f), EXP + 1, CTL + 1, CTL + 6, ...range(ASSIGNS).flatMap((n) => [ASSIGN + 16 * n + 1, ASSIGN + 16 * n + 15]), at(0x50b)];

// ------------------------------------------------------------------ name
export const NAME = at(0x500), CHARS = 11;
/** Codes 10-1F are symbols of the unit's own display; only 1A (II, as in MS1959) is known by its use. */
export const SYMBOLS = { ...Object.fromEntries(range(16).map((i) => [0x10 + i, String.fromCharCode(0x2410 + i)])), 0x1a: 'Ⅱ', 0x7e: '→', 0x7f: '←' };

// ------------------------------------------------------------------ a patch to start from
const START = { lp_11d: 100, fb_101: 50, fb_102: 50, fb_103: 30, fb_105: 60, fb_107: 50, fb_108: 30, cs_10a: 50, cs_10b: 50, cs_10c: 50, cs_10d: 50, cs_10e: 50, cs_10f: 30, cs_110: 50, cs_111: 50, wah_113: 50, wah_115: 1, wah_116: 1, wah_117: 50, wah_118: 30, wah_119: 50, wah_11a: 50, od_11f: 40, od_120: 50, od_121: 50, od_122: 50, pre_124: 40, pre_125: 50, pre_126: 50, pre_127: 50, pre_128: 30, pre_129: 50, pre_12b: 1, sp_12c: 2, sp_12f: 0,
  eq_131: 7, eq_132: 1, eq_134: 16, eq_135: 1, mod_139: 1, mod_13c: 24, mod_13d: 50, mod_13f: 16, mod_142: 0, mod_145: 24, mod_146: 50, mod_148: 18, mod_14f: 30, mod_150: 50, mod_151: 60, mod_152: 50, mod_155: 30, mod_156: 50, mod_157: 60, mod_158: 40, mod_15a: 50, mod_15c: 7, mod_15d: 1, mod_15f: 16, mod_160: 1, mod_164: 200, mod_166: 20, mod_167: 60, mod_16a: 2, mod_16b: 50, mod_16c: 50, mod_16d: 100, mod_16e: 50, mod_171: 50, mod_173: 0, mod_174: 60, mod_175: 30, mod_177: 30, mod_178: 50, mod_179: 50, mod_17a: 60, mod_17b: 50, mod_17c: 1, mod_17f: 50, mod_200: 50, mod_201: 50, mod_202: 20, mod_203: 30, mod_204: 50, mod_205: 50, mod_206: 1, mod_207: 20, mod_20a: 50, mod_20b: 0,
  dd_20e: 400, dd_210: 6, dd_211: 50, dd_212: 30, dd_216: 9, dd_217: 40, ce_219: 1, ce_21a: 40, ce_21b: 50, ce_21c: 8, ce_21d: 9, pn_220: 1, pn_221: 60, pn_222: 60, pn_223: 50, rv_224: 3, rv_225: 24, rv_226: 10, rv_227: 2, rv_228: 6, rv_229: 8, rv_22a: 25, ns_22c: 40, ns_22d: 40 };
/** All effects off, plain settings (made here, not a factory sound). */
export function blank() {
  const d = new Uint8Array(SIZE); d.set(PLAIN, CHAIN); d.fill(32, NAME, NAME + CHARS + 1); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME);
  for (const p of params) { if (p.section === 'control') continue; if (p.format === gain.format) writeParam(d, p, 20); else if (/Level$/.test(p.label) || p.group === 'Levels') writeParam(d, p, 100); }
  for (const [k, v] of Object.entries(START)) writeParam(d, byKey.get(k), v);
  const range127 = (o) => { d[o + 9] = 127; }, foot = 121;
  d[EXP] = foot; d[EXP + 5] = 100; d[CTL] = 100; d[CTL + 5] = 1; d[CTL + 7] = 1; d[7] = 1;
  for (let n = 0; n < ASSIGNS; n++) { const o = ASSIGN + 16 * n; d[o] = foot; d[o + 5] = 100; range127(o); }
  return d;
}
const CONTROLS = [EXP, CTL, ...range(ASSIGNS).map((n) => ASSIGN + 16 * n)];
/** The plain part of a patch: every value inside its range (leaving MIDI Bulk Load the unit damages assigns beyond it), every effect once in the chain. */
export function fit(src) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d.set(chainOf(d), CHAIN); d[0] &= 3; for (const i of [1, 2, 3, 4, 5]) d[i] &= 15; d[7] &= 3;
  for (let i = NAME; i <= NAME + CHARS; i++) if (d[i] < 0x10 || d[i] > 0x7f) d[i] = 32;
  for (const o of CONTROLS) { if (d[o] > 125) d[o] = 125; const max = targetValues(d[o]).max; for (const n of [2, 4]) if (d[o + n] * 128 + d[o + n + 1] > max) { d[o + n] = max >> 7; d[o + n + 1] = max & 127; } }
  for (const p of params) { if (/^chain|_(on|group|target|min|max|lo|hi)$/.test(p.key)) continue; const v = p.get ? p.get(d) : d[p.offset], w = clampParam(p, v); if (w !== v) writeParam(d, p, w); }
  for (let n = 0; n < ASSIGNS; n++) { const o = ASSIGN + 16 * n; d[o + 9] = Math.max(1, Math.min(127, d[o + 9])); d[o + 8] = Math.min(d[o + 8], d[o + 9] - 1); }
  return d;
}

// ------------------------------------------------------------------ quick settings (U1-U5 and presets of each effect, of the pedals and of the assigns)
/** Kinds by the unit's numbers: label, first place, length, how many presets, for a kind with a branch the places its branches start at. */
export const QUICK = [
  ['Feedbacker / Slow Gear', 0x100, 7, 5, [0x101, 0x107]], ['Compressor / Limiter', 0x109, 5, 10, [0x10a, 0x10e]], ['Wah', 0x112, 9, 10, [0x113, 0x115]], ['Overdrive / Distortion', 0x11e, 5, 11], ['Preamp', 0x123, 9, 20], ['SP Simulator', 0x12c, 4, 14], ['Equalizer', 0x130, 9, 11],
  ['Modulation', 0x139, 22, 61, [0x13a, 0x14f, 0x154, 0x15b, 0x164, 0x168, 0x170, 0x174, 0x178, 0x17b]], ['Delay', 0x20c, 13, 10], ['Chorus', 0x219, 6, 10], ['Tremolo / Pan', 0x21f, 5, 10], ['Reverb', 0x224, 7, 10], ['EXP PEDAL', 0x300, 6, 10], ['CTL PEDAL', 0x306, 8, 8], ['ASSIGN', 0x30e, 16, 21],
].map(([label, start, size, presets, branches = null], kind) => ({ kind, label, first: at(start), size, presets, branches: branches?.map(at) ?? null }));
export const QUICK_SIZE = 34, QUICK_NAME = 23;
const LENGTHS = { 0: [6, 2], 1: [4, 4], 2: [2, 8], 7: [21, 5, 7, 9, 4, 8, 4, 4, 3, 17] };
/** Where in a patch byte i of a setting of kind q sits (i > 0 depends on the branch); -1: nowhere. */
const spot = (q, i, branch) => (!i ? q.first : i >= q.size ? -1 : !q.branches ? q.first + i : i - 1 < LENGTHS[q.kind][branch] ? q.branches[branch] + i - 1 : -1);
const kindOf = (x) => QUICK[Math.min(14, x[0])], branchOf = (q, x) => (q.branches ? Math.min(q.branches.length - 1, x[1]) : 0);
/** Lay a setting [kind, 22 bytes, name] into a patch, and take one out of it. */
export function layQuick(x, d) { const q = kindOf(x), b = branchOf(q, x); for (let i = 0; i < q.size; i++) { const o = spot(q, i, b); if (o >= 0) d[o] = x[1 + i]; } return d; }
export function takeQuick(d, kind, x = initQuick(kind)) { const q = QUICK[kind], b = q.branches ? d[q.first] : 0; x[0] = kind; for (let i = 0; i < 22; i++) { const o = i < q.size ? spot(q, i, b) : -1; x[1 + i] = o >= 0 ? d[o] : 0; } return x; }
export function initQuick(kind = 0) { const x = new Uint8Array(QUICK_SIZE); x.fill(32, QUICK_NAME); x.set(Array.from('INIT', (c) => c.charCodeAt(0)), QUICK_NAME); const q = QUICK[kind], d = blank(), b = q.branches ? d[q.first] : 0; x[0] = kind; for (let i = 0; i < q.size; i++) { const o = spot(q, i, b); if (o >= 0) x[1 + i] = d[o]; } return x; }
const WIDE = new Map(params.filter((p) => p.size === 2 && p.section !== 'control').map((p) => [p.offset, 2]));
/** The settings the unit uses now, from the first place to the last: those of a kind that is not chosen left out. [[offset, bytes]] */
export function usedPlaces(d) {
  const out = [], idle = new Set(QUICK.filter((q) => q.branches && q.kind < 12).flatMap((q) => q.branches.flatMap((o, i) => (i === d[q.first] ? [] : range(LENGTHS[q.kind][i]).map((n) => o + n)))));
  for (let o = at(0x100); o < at(0x22f); o++) { if (idle.has(o) || SPARE.includes(o)) continue; const n = WIDE.get(o) ?? 1; out.push([o, n]); o += n - 1; }
  return out;
}
// another kind of an effect: its own settings go along, for a patch is sent without those of the kinds it does not use
for (const q of QUICK) if (q.branches) { const p = params.find((x) => x.offset === q.first), own = new Set(q.branches.flatMap((o, i) => range(LENGTHS[q.kind][i]).map((n) => o + n))); p.send = (_v, ctx, d) => [change(ctx, d, p.offset, 1), ...usedPlaces(d).filter(([o]) => own.has(o)).map(([o, n]) => change(ctx, d, o, n))]; }
const inQuick = (q, p) => !/_on$|^chain/.test(p.key) && (q.branches ? p.offset === q.first || q.branches.some((o, i) => p.offset >= o && p.offset < o + LENGTHS[q.kind][i]) : p.offset >= q.first && p.offset < q.first + q.size);
export const QUICK_PARAMS = [
  { key: 'q_kind', label: 'Setting of', section: 'all', group: 'Quick setting', offset: 0, options: QUICK.map((q) => [q.kind, q.label]), control: 'list', relayout: true, generator: false, get: (x) => x[0], set: (x, v) => { if (x[0] === v) return; const name = x.slice(QUICK_NAME); x.set(initQuick(v)); x.set(name, QUICK_NAME); } },
  ...QUICK.flatMap((q) => params.filter((p) => inQuick(q, p)).map((p) => {
    const wide = (x) => layQuick(x, blank()), { send, ...rest } = p, branch = q.branches ? Math.max(0, q.branches.findIndex((o, i) => p.offset >= o && p.offset < o + LENGTHS[q.kind][i])) : 0;
    return {
      ...rest, key: `q_${p.key}`, section: 'all', group: /^HR\d$/.test(p.group) ? p.group : q.label, offset: 1 + (p.offset === q.first ? 0 : q.branches ? 1 + p.offset - q.branches[branch] : p.offset - q.first), generator: false, relayout: !!(p.relayout || p.offset === q.first),
      get: (x) => { const v = readParam(x[0] === q.kind ? wide(x) : blank(), p); return v; }, set: (x, v) => { if (x[0] !== q.kind) return; const d = wide(x); writeParam(d, p, v); takeQuick(d, q.kind, x); },
      dynamic: (x, ctx) => (x[0] === q.kind ? p.dynamic?.(wide(x), ctx) ?? {} : { hidden: true }),
    };
  })),
];
export const fitQuick = (src) => { const x = Uint8Array.from({ length: QUICK_SIZE }, (_, i) => src[i] ?? 0); x[0] = Math.min(14, x[0]); const d = fit(layQuick(x, blank())); takeQuick(d, x[0], x); for (let i = QUICK_NAME; i < QUICK_SIZE; i++) if (x[i] < 0x10 || x[i] > 0x7f) x[i] = 32; return x; };

// ------------------------------------------------------------------ system settings
export const patchLabel = (n) => { const m = n < 100 ? n : n - 100; return `${n < 100 ? 'UG' : 'PG'}${Math.floor(m / 25) + 1}-${Math.floor((m % 25) / 5) + 1}-${(m % 5) + 1}`; };
export const PATCHES = { object: 'patch', values: range(250), label: patchLabel, slot: (v) => (v < 100 ? [0, v] : [1, v - 100]) };
const TOPS = (a, b, c, d) => a * TOP + b * 2 ** 14 + c * 128 + d;
/** The settings in this order: address, length. */
export const PARTS = [[TOPS(0, 0, 0, 0), 3], [TOPS(1, 0, 0, 0), 6], [TOPS(1, 1, 0, 0), 5], [TOPS(1, 2, 0, 0), 6], [TOPS(1, 4, 0, 0), 14], [TOPS(1, 5, 0, 0), 20], [TOPS(2, 0, 0, 0), 5], [TOPS(1, 2, 16, 0), 768], [TOPS(1, 3, 0, 0), 348]]
  .reduce((all, [addr, size]) => [...all, { addr, size, offset: all.length ? all.at(-1).offset + all.at(-1).size : 0 }], []);
const [TUNER, GLOBAL, SYS, MIDI, OD, PRE, MANUAL, MAP, SCALE] = PARTS.map((p) => p.offset);
export const SYSTEM_SIZE = PARTS.at(-1).offset + PARTS.at(-1).size, SCALES = 29;
const sys = (key, label, group, offset, v, extra = {}) => ({ key, label, group, section: 'set', offset, ...(Array.isArray(v) ? { options: v, control: v === ONOFF ? 'switch' : 'list' } : v), ...extra });
const JACK = list('GROUP Up', 'GROUP Down', 'MANUAL On/Off', 'TUNER On/Off', 'Foot Volume', 'MIDI Start/Stop', 'MMC Play/Stop', 'Assignable'), CCS = list('Off', ...range(31, 1).map((n) => `#${n}`), ...range(63, 33).map((n) => `#${n}`));
const OD_ROWS = [['Bottom', ['Tight 2', 'Tight 1', 'Normal', 'Boomy 1', 'Boomy 2']], ['Attack', ['Mild 2', 'Mild 1', 'Normal', 'Sharp 1', 'Sharp 2']], ['Top', ['Dark 5', 'Dark 4', 'Dark 3', 'Dark 2', 'Dark 1', 'Normal', 'Bright 1', 'Bright 2']], ['Type', ['Overdrive', 'Dist [Low]', 'Dist [Middle]', 'Dist [High]']], ['Low', [-3, 5]], ['Middle', [-6, 9]], ['High', [-9, 4]]];
const PRE_ROWS = [['Bottom', ['Tight 4', 'Tight 3', 'Tight 2', 'Tight 1', 'Normal']], ['Top', ['Mild 5', 'Mild 4', 'Mild 3', 'Mild 2', 'Mild 1', 'Normal', 'Sharp 1', 'Sharp 2']], ['Volume Type', ['Normal', 'Bright 1', 'Bright 2', 'Bright 3', 'Bright 4']], ['3Tone', ['JC-120', 'American [1]', 'American [2]', 'American [3]', 'British [1]', 'British [2]', 'British [3]']], ['Clip Type', ['Pre Tone', 'Post Tone']], ['Presence', ['Type [1]', 'Type [2]', 'Type [3]', 'Type [4]']], ['Gain', ['Low', 'High']], ['Low', [-2, 4]], ['High', [-4, 4]], ['Cabinet', ['Built In', 'Stack']]];
const cutBoost = ([lo, hi]) => range(hi - lo + 1, lo).map((n) => (n < 0 ? `Cut ${-n}` : n ? `Boost ${n}` : 'Flat'));
const custom = (rows, base, key, name) => [0, 1].flatMap((u) => rows.map(([label, t], i) => sys(`${key}${u + 1}_${i}`, label, `${name}${u + 1}`, base + u * rows.length + i, list(...(typeof t[0] === 'number' ? cutBoost(t) : t)), { section: 'custom' })));
const MANUALS = range(14);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
export const SYSTEM_PARAMS = [
  sys('setting', 'Your Setting', 'Global', GLOBAL, list('Gt.Amp(Combo)', 'Gt.Amp(Stack)', 'Power Amp(Combo)', 'Power Amp(Stack)', 'Line(Headphones)'), { help: 'What the output goes to' }), sys('low', 'Low EQ', 'Global', GLOBAL + 1, gain, { help: 'Added to every patch' }), sys('high', 'High EQ', 'Global', GLOBAL + 2, gain, { help: 'Added to every patch' }), sys('ns', 'NS Threshold', 'Global', GLOBAL + 3, gain, { help: 'Added to the noise suppressor of every patch' }), sys('reverb', 'Reverb Level', 'Global', GLOBAL + 4, num(0, 100, { step: 2, unit: '%' }), { help: 'Scales the reverb of every patch' }), sys('speaker', 'SP Simulator', 'Global', GLOBAL + 5, list('Patch Data', 'Always Off', 'Always On')),
  sys('dial', 'Dial Function', 'System', SYS, list('P.NUMBER & VALUE', 'VALUE Only')), sys('jack1', 'EXP/CTL 1 JACK', 'System', SYS + 1, JACK), sys('jack2', 'EXP/CTL 2 JACK', 'System', SYS + 2, JACK), sys('change', 'PatchChange Mode', 'System', SYS + 3, list('Switch It Now', 'Wait for a NUM.'), { help: 'Whether a bank pedal changes the patch at once or waits for a number pedal' }), sys('hold', 'Assign Hold', 'System', SYS + 4, ONOFF, { help: 'On: pedals keep their value when the patch changes' }),
  sys('pitch', 'TUNER Pitch', 'Tuner', TUNER, range(11).map((i) => [i, `A = ${435 + i}Hz`])), sys('strings', 'TUNER String', 'Tuner', TUNER + 1, list('Display Off', 'Display On', 'Display On (♭)', 'Display On (♭♭)'), { help: '♭: strings tuned a semitone down. ♭♭: a whole tone down' }), sys('tuner', 'TUNER Out', 'Tuner', TUNER + 2, list('Mute', 'Bypass')),
  sys('pc', 'MIDI PC OUT', 'MIDI', MIDI, ONOFF, { help: 'Send a program change when a patch is selected on the unit' }), ...['MIDI EXP Number', 'MIDI CTL Number', 'MIDI EXP1 Number', 'MIDI EXP2 Number'].map((t, i) => sys(`cc${i}`, t, 'MIDI', MIDI + 1 + i, CCS, { help: `The controller number that ${['the EXP pedal', 'the CTL pedal', 'EXP/CTL 1 JACK', 'EXP/CTL 2 JACK'][i]} sends` })), sys('select', 'MIDI Map Select', 'MIDI', MIDI + 5, list('Fix', 'Prog'), { help: 'Prog: program changes go through the program map. This editor needs Fix to open and play patches' }),
  ...range(5).map((i) => sys(`manual${i + 1}`, `Pedal ${i + 1}`, 'Manual mode', MANUAL + i, MANUALS.map((n) => [n, `${EFFECTS[n].name}: ${EFFECTS[n].label}`]), { relayout: true, set: (d, v) => { const j = range(5).find((k) => d[MANUAL + k] === v); if (j !== undefined) d[MANUAL + j] = d[MANUAL + i]; d[MANUAL + i] = v; }, get: (d) => d[MANUAL + i] })),
  ...custom(OD_ROWS, OD, 'od', 'Custom OD'), ...custom(PRE_ROWS, PRE, 'pre', 'Custom PRE'),
  ...range(SCALES).flatMap((s) => NOTES.map((t, n) => sys(`scale${s + 1}_${n}`, t, `User${s + 1}`, SCALE + 12 * s + n, range(49).map((v) => { const m = n + v - 24; return [v, `${NOTES[((m % 12) + 12) % 12]} (${signed(v - 24)})`]; }), { section: `scale${Math.floor(s / 10)}`, generator: false }))),
  ...range(3).flatMap((b) => range(128).map((i) => { const o = MAP + 256 * b + 2 * i; return { key: `map${b}_${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: `map${b}`, offset: o, size: 2, min: 0, max: 249, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, ...programList(PATCHES), control: 'list' }; })),
];
export const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'custom', label: 'Custom OD, PRE' }, ...[0, 1, 2].map((i) => ({ key: `scale${i}`, label: `Scales ${10 * i + 1}-${Math.min(29, 10 * i + 10)}` })), ...[0, 1, 2].map((i) => ({ key: `map${i}`, label: `Program map, bank ${i}` }))];
const DIATONIC = [0, 2, 4, 5, 7, 9, 11];
/** Harmony of a scale: `steps` steps of C major above the note; a note outside it moves as the one below. */
const shift = (note, steps) => { const i = DIATONIC.findLastIndex((x) => x <= note), k = i + steps; return DIATONIC[((k % 7) + 7) % 7] + 12 * Math.floor(k / 7) - DIATONIC[i]; };
export function initSystem() {
  const d = new Uint8Array(SYSTEM_SIZE); d.set([5, 0, 1, 0, 20, 20, 20, 50, 0, 0, 7, 7, 1, 1, 1, 7, 79, 0, 0, 0], 0); for (const u of [0, 7]) d.set([2, 2, 5, 1, 3, 6, 9], OD + u); for (const u of [0, 10]) d.set([4, 5, 0, 1, 1, 0, 0, 2, 4, 0], PRE + u); d.set([1, 4, 8, 9, 10], MANUAL);
  range(3).forEach((b) => range(128).forEach((i) => { const v = Math.min(249, 100 * b + i); d.set([v >> 7, v & 127], MAP + 256 * b + 2 * i); }));
  range(SCALES).forEach((s) => range(12).forEach((n) => { d[SCALE + 12 * s + n] = Math.max(0, Math.min(48, 24 + shift(n, s - 14))); }));
  return d;
}
/** Every value inside its range. */
export function fitSystem(src) { const d = Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => src[i] ?? 0); for (const p of SYSTEM_PARAMS) { const v = readParam(d, p), w = p.options ? Math.min(v, p.options.at(-1)[0]) : Math.max(p.min, Math.min(p.max, v)); if (w !== v) d[p.offset + (p.size ?? 1) - 1] = p.size ? w & 127 : w, p.size && (d[p.offset] = w >> 7); } return d; }

/** The names of the 150 presets, as the unit shows them. */
export const PRESETS = ("TUBE STACK|BOOGIE LEAD|EDDIES 5150|SLDN LEAD|HEAVY METAL|HARD BLUES|TURBO OD-2|POWER DIST|METAL ZONE|DISTORTION-|HARD GRUNGE|'60s FUZZ|OD1+MS1959|MIDRANGE DS|FAT MS1959|SWEET LEAD|MELLOW LEAD|BRIAN ECHO|BOSTON LEAD|JIMMY STACK|L.A. DRIVE|BOTTOM DIST|DUAL DRIVE|BLUES MAN|CARLOS LEAD|CHORUS 1959|NICE BULGE|ERUPTION|FIXED WAH|PEP GIRLS|VERY HAZY|NY JAZZROCK|'60s BLUES|'90s ERIC|CLASSIC DS|MATCH DRIVE|CRUNCH TWIN|BLUES LEAD|VINTAGE OD1|BLUES BD-2|FAT CRUNCH|VOXY BEATLE|WEST COAST|ROCK'N'ROLL|LARRY's 335|FISH&CHIPS|COOL CRUNCH|MILD CRUNCH|UK CRUNCH|FUNK MASTER|I WANT TELL|TIGHT DRIVE|CLEAN LEAD|'80s UK|USA CRUNCH|JC-120|BLACK PANEL|CUTTING|ARPEGGIO|AC.GUITAR|MILD JAZZ|MELLOW COMP|R&B CRUNCH|MILD SOLO|CLEAN LINE|VERY JUICY|NEW ENGLAND|SOLO E.AcGt|SLOW ATTACK|PRESENCE|GEORGE 12st|SWEDISH POP|DUAL ECHO|UNPLUGGED|SWAY CHORUS|-1 OCTAVE|HARMONY inC|HEAVY -4th|DETUNE HR|PEDAL SHIFT|DIMINISHED|PEDAL UP|3VOICES HR|STEREO HR|MY PARTNER|VINTAGE WAH|STACK WAH|COMP WAH|WAH DRIVE|PANNING WAH|FUNKY WAH|CRYING CAT|PEDAL VCF|WAH FUZZ|FUNK RHYTHM|METAL FLANG|JET POWER|STEREO FL|FLANGING CH|CLASSIC PH|SUPER PHASE|PHASE ECHO|Bi PHASE|COMP PHASE|RHODES PAN|SURF MUSIC|MACHINE GUN|VIBRATO|PAN PHASE|TALKING MOD|RANDOM TALK|GROOVE!|PEDAL TALK|RING ECHO|ETHNIC BELL|RING FUZZ|-1OCT RING|PEDAL RING|RING TRIP|RING WAH|GTSYN BRASS|SQUARE LEAD|SAW LEAD|SYNTH BASS|SQUARE BASS|STRINGS|RESO LEAD|PAD ECHO|SYNTH + Gt|GATE SYNTH|FANTASY|TRIP PHASE|ROTARY|SPACE ECHO|MONSTER CRY|TELEPHONE|FLASHBACK|REVERSE PAN|MOD ECHO|ORGAN TONE|CLEAN←→SOLO|SYNTH←→LEAD|FADE OUT|NOISE STORM|DRIVE←→SOLO|PEDAL F.B.|AUTO RING|PHASE DELAY|PEDAL OCTAV|PEDAL DOWN").split('|');
