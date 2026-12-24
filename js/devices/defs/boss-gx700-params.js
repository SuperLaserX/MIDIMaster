// Boss GX-700 guitar effects processor: the parameters of a patch and of the system settings, as its OS 1.10 shows and takes
// them (docs/devices/boss-gx700.md). A patch is its fourteen SysEx blocks one after the other, one byte per value up to 127,
// wider values as nibbles or as two 7-bit bytes, high first. Ranges are what the unit keeps of a change it is sent.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';

export const MODEL = [0x79];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);

// ------------------------------------------------------------------ blocks
const SIZES = [66, 8, 13, 6, 10, 4, 7, 5, 5, 77, 21, 9, 5, 9];
export const BLOCKS = SIZES.map((size, i) => ({ index: i, size, offset: SIZES.slice(0, i).reduce((a, b) => a + b, 0) }));
export const SIZE = 245;
export const SYSTEM = 19, MAP = 128, SYSTEM_SIZE = SYSTEM + 2 * MAP;
export const LIVE = 8 * 2 ** 21, TEMP = 4 * 2 ** 21, SYS = 2 * 2 ** 21; // one parameter; the patch being played; the system settings
const spotOf = (offset) => { const b = BLOCKS.findLast((x) => x.offset <= offset); return b.index * 128 + offset - b.offset; };
/** One change, heard at once. */
export const change = (ctx, d, offset, size) => dt1(MODEL, ctx.deviceId, intToAddr(LIVE + spotOf(offset)), Array.from(d.slice(offset, offset + size)));

// ------------------------------------------------------------------ texts
const list = (...t) => t.map((x, i) => [i, x]);
const ONOFF = list('OFF', 'ON');
const CC = [...range(31, 1), ...range(32, 64)].map((n) => `MIDI CC#${n}`);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const number = (t) => { const m = /[-+]?\d+(\.\d+)?/.exec(String(t).replace(/\s+/g, '')); return m ? Number(m[0]) : NaN; };
/** A number with a unit: shown = stored * step + add. */
const num = (min, max, { add = 0, step = 1, unit = '', plus = false, digits = 0, zero = null } = {}) => ({
  min, max,
  format: (v) => { if (zero !== null && v === 0) return zero; const n = v * step + add; return `${plus && n > 0 ? '+' : ''}${n.toFixed(digits)}${unit}`; },
  parse: (t) => { if (zero !== null && String(t).trim().toUpperCase() === zero) return 0; const n = number(t); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round((n - add) / step))) : undefined; },
});
const level = num(0, 100), tone = num(0, 100, { add: -50, plus: true }), gain = num(0, 40, { add: -20, unit: 'dB', plus: true }), wide = num(0, 200, { add: -100, plus: true });
const orOff = num(0, 100, { zero: 'OFF' }), percent = num(1, 400, { unit: '%' });
const share = (a, b) => ({ min: 0, max: 100, format: (v) => `${a}${100 - v}:${v}${b}`, parse: (t) => { const m = new RegExp(`^\\s*(${a})?\\s*(\\d+)\\s*(${b})?`, 'i').exec(String(t)); if (!m) return undefined; const n = Math.min(100, Number(m[2])); return m[3] && !m[1] ? n : 100 - n; } });
const pan = share('L', 'R'), balance = share('D', 'E');
export const LOW_CUT = list('FLAT', '55Hz', '110Hz', '165Hz', '220Hz', '280Hz', '340Hz', '400Hz', '500Hz', '630Hz', '800Hz');
export const HI_CUT = list('500Hz', '630Hz', '800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz', '5.00kHz', '6.30kHz', '8.00kHz', '10.0kHz', '12.5kHz', 'FLAT');
export const MID_FREQ = list('100Hz', '125Hz', '160Hz', '200Hz', '250Hz', '315Hz', '400Hz', '500Hz', '630Hz', '800Hz', '1.00kHz', '1.25kHz', '1.60kHz', '2.00kHz', '2.50kHz', '3.15kHz', '4.00kHz', '5.00kHz', '6.30kHz', '8.00kHz', '10.0kHz');
const DELAY_INTERVAL = list('1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1.0', '1.5', '2.0', '3.0', '4.0');
const KEYS = list(...['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F# (G♭)', 'G', 'A♭', 'A', 'B♭', 'B'].map((k) => `${k} maj`), ...['A', 'B♭', 'B', 'C', 'C#', 'D', 'D# (E♭)', 'E', 'F', 'F#', 'G', 'G#'].map((k) => `${k} min`));
const STEPS = ['2nd', '3rd', '4th', '5th', '6th', '7th'];
export const INTERVALS = list('-2 oct', ...STEPS.toReversed().map((s) => `-1 oct -${s}`), '-1 oct', ...STEPS.toReversed().map((s) => `-${s}`), 'Unison', ...STEPS.map((s) => `+${s}`), '+1 oct', ...STEPS.map((s) => `+1 oct +${s}`), '+2 oct');
const VOWELS = list('a', 'e', 'i', 'o', 'u');
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MODES = ['FLANGER', 'PHASER', 'P.SHIFTER', 'HARMONIST', 'VIBRATO', 'RING MOD', 'HUMANIZER'];

// ------------------------------------------------------------------ effects
/** The thirteen effects in the order of their numbers in the chain: name, block, the parameter saying which kind it is. */
export const EFFECTS = [
  ['COMP', 1, 'comp_1'], ['WAH', 2, 'wah_1'], ['OD/DIST', 3, 'dist_1'], ['PREAMP', 4, 'pre_1'], ['LOOP', 5, 'loop_3'], ['3BAND EQ', 6, null], ['SP.SIM', 7, 'sp_1'],
  ['NS', 8, null], ['MOD', 9, 'mod_1'], ['DELAY', 10, 'delay_1'], ['CHORUS', 11, 'cho_1'], ['TREM/PAN', 12, 'trem_1'], ['REVERB', 13, 'rev_1'],
].map(([name, block, kind], i) => ({ n: i + 1, name, block, kind }));
export const isOn = (d, e) => d[BLOCKS[e.block].offset] === 1;
export const CHAIN = 1; // offset of the chain: thirteen effect numbers
/** The chain with every effect once: an unusable one becomes the factory's plain order. */
export function chainOf(d) { const c = Array.from(d.slice(CHAIN, CHAIN + 13)); return new Set(c).size === 13 && c.every((x) => x >= 1 && x <= 13) ? c : range(13, 1); }

const params = [], add = (p) => { params.push(p); return p; };
/** Rows of one effect: [offset, label, values, extra]. */
function effect(block, key, section, group, rows, cards = () => group) {
  for (const [at, label, v, extra = {}] of rows) {
    const { when, ...more } = extra, values = Array.isArray(v) ? { options: v, ...(v === ONOFF ? { control: 'switch' } : { control: 'list' }) } : v;
    const p = { key: `${key}_${at}`, label, section, group: more.group ?? cards(at), offset: BLOCKS[block].offset + at, ...values, ...more };
    const inner = p.dynamic, bytes = p.nibbles ?? p.size ?? 1;
    if (when) p.dynamic = (d, ctx) => (when((o) => d[BLOCKS[block].offset + o]) ? inner?.(d, ctx) ?? {} : { hidden: true });
    if (!p.send) p.send = (_v, ctx, d) => change(ctx, d, p.offset, bytes);
    add(p);
  }
}
/** A value of two 7-bit bytes. */
const pair = (block, at) => { const o = BLOCKS[block].offset + at; return { size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } }; };
const kinds = (...names) => ({ options: list(...names), control: 'list', relayout: true });
const SW = [0, 'Effect', ONOFF, { relayout: true }];

add({ key: 'level', label: 'Output level', section: 'patch', group: 'Output', offset: 0, ...level, send: (_v, ctx, d) => change(ctx, d, 0, 1) });
range(13).forEach((i) => add({
  key: `chain${i + 1}`, label: String(i + 1), section: 'patch', group: 'Chain', offset: CHAIN + i, options: EFFECTS.map((e) => [e.n, e.name]), control: 'list', relayout: true, generator: false,
  help: 'The effect at this place, from the input. The one that was here takes the other\'s place',
  get: (d) => chainOf(d)[i], set: (d, v) => { const c = chainOf(d), was = c[i], j = c.indexOf(v); if (j >= 0) { c[j] = was; c[i] = v; } d.set(c, CHAIN); },
  send: (_v, ctx, d) => change(ctx, d, CHAIN, 13),
}));

const is = (at, ...v) => ({ when: (g) => v.includes(g(at)) });
effect(1, 'comp', 'drive', 'COMP', [SW, [1, 'Mode', kinds('COMPRESSOR', 'LIMITER')], [2, 'Sustain', level, is(1, 0)], [3, 'Attack', level, is(1, 0)], [4, 'Threshold', level, is(1, 1)], [5, 'Release', level, is(1, 1)], [6, 'Tone', tone], [7, 'Level', level]]);
effect(2, 'wah', 'drive', 'WAH', [SW, [1, 'Mode', kinds('PEDAL WAH', 'SW-PDL WAH', 'AUTO WAH')], [2, 'Frequency', level, is(1, 0, 1)], [3, 'Polarity', list('DOWN', 'UP'), is(1, 2)], [4, 'Sensitivity', level, is(1, 2)], [5, 'Manual', level, is(1, 2)], [6, 'Peak', level],
  [7, 'Pedal', list('FIXED', 'EXP PEDAL', 'FC-200 EXP', ...CC), { ...is(1, 0, 1), help: 'What moves the wah. FIXED: it stays at Frequency' }], [8, 'Pedal min', level, is(1, 0, 1)], [9, 'Pedal max', level, is(1, 0, 1)], [10, 'Rate', level, is(1, 2)], [11, 'Depth', level, is(1, 2)], [12, 'Level', level]]);
effect(3, 'dist', 'drive', 'OD/DIST', [SW, [1, 'Type', list('VINTAGE OD', 'TURBO OD', 'BLUES', 'DISTORTION', 'TURBO DS', 'METAL', 'FUZZ')], [2, 'Drive', level], [3, 'Bass', tone], [4, 'Treble', tone], [5, 'Level', level]]);
const MATCH = 2; // the MATCHDRIVE amplifier turns PRESENCE round
effect(4, 'pre', 'drive', 'PREAMP', [SW, [1, 'Type', kinds('JC-120', 'CLEAN TWIN', 'MATCHDRIVE', 'BG LEAD', 'MS1959(I)', 'MS1959(II)', 'MS1959(I+II)', 'SLDN LEAD', 'METAL 5150')], [2, 'Volume', level], [3, 'Bass', level], [4, 'Middle', level], [5, 'Treble', level],
  [6, 'Presence', level, { dynamic: (d) => (d[BLOCKS[4].offset + 1] === MATCH ? num(0, 100, { step: -1 }) : {}) }], [7, 'Master', level], [8, 'Bright', ONOFF, is(1, 0, 1, 3)], [9, 'Gain', list('LOW', 'MIDDLE', 'HIGH')]]);
effect(5, 'loop', 'tone', 'LOOP', [SW, [1, 'Return level', level], [2, 'Send level', level], [3, 'Mode', list('SERIES', 'PARALLEL'), { help: 'How the unit on the SEND and RETURN sockets is wired in' }]]);
effect(6, 'eq', 'tone', '3BAND EQ', [SW, [1, 'Low gain', gain], [2, 'Mid freq', MID_FREQ], [3, 'Mid gain', gain], [4, 'Mid Q', list('0.5', '1', '2', '4', '8', '16')], [5, 'High gain', gain], [6, 'Level', gain]]);
effect(7, 'sp', 'tone', 'SP.SIM', [SW, [1, 'Type', list('SMALL', 'MIDDLE', 'JC-120', 'BUILT IN1', 'BUILT IN2', 'BUILT IN3', 'BUILT IN4', 'BG STACK1', 'BG STACK2', 'MS STACK1', 'MS STACK2', 'METALSTACK')], [2, 'Mic setting', range(10, 1).map((n) => [n, String(n)]), { help: '1: in front of the middle of the cone; higher: further out' }], [3, 'Mic level', level], [4, 'Direct level', level]]);
effect(8, 'ns', 'tone', 'NS', [SW, [1, 'Threshold', level], [2, 'Release', level], [3, 'Detect', list('GUITAR IN', 'NS IN'), { help: 'The signal that opens it: the guitar at the input, or what arrives here in the chain' }], [4, 'Level', level]]);

// ------------------------------------------------------------------ modulation
const M = BLOCKS[9].offset, SCALE = M + 0x29, KEY = M + 0x1d, INTERVAL = M + 0x1e;
/** The unit's own harmonies: 29 intervals of 12 notes for C major and for A minor, a character less '0' each (24 = no shift). */
const SCALES = [
  '000000000000222222222222433334343333555556555555767677676766789889898888;::9:;::9:9:<<<<<<<<<<<<>>>>>>>>>>>>@????@?@????AAAAABAAAAAACBCBCCBCBCBBCDEDDEDEDDDDGFFEFGFFEFEFHHHHHHHHHHHHJJJJJJJJJJJJLKKKKLKLKKKKMMMMMNMMMMMMONONOONONONNQPQPPQPQPPPPSRRQRSRRQRQRTTTTTTTTTTTTVVVVVVVVVVVVXWWWWXWXWWWWYYYYYZYYYYYY[Z[Z[[Z[Z[ZZ]\\]\\\\]\\]\\\\\\\\_^^]^_^^]^]^````````````',
  '000000000000222222222222433344343333555556555555767677676766989889898788;::9:;::9:9:<<<<<<<<<<<<>>>>>>>>>>>>@???@@?@????AAAAABAAAAAACBCBCCBCBCBBEDEDDEDEDCDDGFFEFGFFEFEFHHHHHHHHHHHHJJJJJJJJJJJJLKKKLLKLKKKKMMMMMNMMMMMMONONOONONONNQPQPPQPQPPPPSRRQRSRRQRQRTTTTTTTTTTTTVVVVVVVVVVVVXWWWXXWXWWWWYYYYYZYYYYYY[Z[Z[[Z[Z[ZZ]\\]\\\\]\\]\\\\\\\\_^^]^_^^]^]^````````````',
];
export const scaleOf = (key, interval) => range(12).map((n) => SCALES[key < 12 ? 0 : 1].charCodeAt(12 * interval + ((n - key % 12 + 12) % 12)) - 48);
const voiceScale = (d, v) => range(12).map((n) => d[SCALE + 3 * n + v]);
/** The voice plays notes chosen one by one, not the interval's. */
export const isUser = (d, v) => { const want = scaleOf(Math.min(23, d[KEY]), Math.min(28, d[INTERVAL + v])); return voiceScale(d, v).some((x, n) => x !== want[n]); };
const fill = (d, v) => scaleOf(d[KEY], d[INTERVAL + v]).forEach((x, n) => { d[SCALE + 3 * n + v] = x; });
const sendScale = (ctx, d) => range(12).map((n) => change(ctx, d, SCALE + 3 * n, 3));
const USER = 29;
const intervalParam = (v) => [0x1e + v, `Voice ${v + 1} interval`, INTERVALS, {
  ...is(1, 3), relayout: true, options: [...INTERVALS, [USER, 'USER']], help: 'In the key. USER: the notes selected under User scale',
  get: (d) => (isUser(d, v) ? USER : d[INTERVAL + v]), set: (d, x) => { if (x === USER) return; d[INTERVAL + v] = Math.min(28, x); fill(d, v); },
  send: (_x, ctx, d) => [change(ctx, d, INTERVAL + v, 1), ...sendScale(ctx, d)],
}];
const voices = (at, label, v, extra) => range(3).map((i) => [at + i, `Voice ${i + 1} ${label}`, v, { ...extra, group: `Voice ${i + 1}` }]);
effect(9, 'mod', 'mod', 'MOD', [SW, [1, 'Mode', kinds(...MODES)],
  [2, 'Stages', list('4 STAGE', '6 STAGE', '8 STAGE', '10 STAGE', '12 STAGE'), is(1, 1)],
  [3, 'Trigger', list('OFF', 'ON', 'AUTO'), { ...is(1, 4), help: 'ON: the vibrato starts. AUTO: at each note picked' }], [4, 'Rise time', level, is(1, 4)],
  [5, 'Type', kinds('AUTO', 'PEDAL'), is(1, 6)], [6, 'Vowel 1', VOWELS, is(1, 6)], [7, 'Vowel 2', VOWELS, is(1, 6)],
  [8, 'Rate', level, { when: (g) => [0, 1, 4].includes(g(1)) || (g(1) === 6 && g(5) === 0) }], [9, 'Depth', level, { when: (g) => [0, 1, 4].includes(g(1)) || (g(1) === 6 && g(5) === 0) }],
  [10, 'Manual', level, is(1, 0, 1)], [11, 'Resonance', { nibbles: 2, ...wide }, is(1, 0, 1)], [13, 'Step', orOff, { ...is(1, 1), help: 'Moves in steps: the rate of the steps' }], [14, 'Separation', { nibbles: 2, ...wide }, is(1, 0)], [16, 'Gate', orOff, is(1, 0)],
  [17, 'Trigger', list('OFF', 'AUTO'), { when: (g) => g(1) === 6 && g(5) === 0, help: 'AUTO: each note picked starts at vowel 1' }],
  [18, 'Pedal', list('EXP PEDAL', 'FC-200 EXP', ...CC), { when: (g) => g(1) === 6 && g(5) === 1 }],
  [19, 'Frequency', num(0, 100, { zero: 'INT' }), { ...is(1, 5), help: 'INT: follows the note played' }], [20, 'Effect level', level, is(1, 5)], [21, 'Direct level', level, is(1, 5)],
  [22, 'Type', list('SLOW', 'FAST', 'MONO'), { ...is(1, 2), help: 'SLOW and FAST take chords, MONO single notes' }],
  ...voices(23, 'pitch', num(0, 48, { add: -24, plus: true }), { ...is(1, 2), help: 'Semitones' }), ...voices(26, 'fine', num(0, 100, { add: -50, plus: true }), { ...is(1, 2), help: 'Cents' }),
  [29, 'Key', KEYS, { ...is(1, 3), relayout: true, set: (d, x) => { const own = range(3).map((v) => isUser(d, v)); d[KEY] = Math.min(23, x); own.forEach((u, v) => { if (!u) fill(d, v); }); }, get: (d) => d[KEY], send: (_v, ctx, d) => [change(ctx, d, KEY, 1), ...sendScale(ctx, d)] }],
  ...range(3).map((v) => { const p = intervalParam(v); p[3].group = `Voice ${v + 1}`; return p; }),
  ...voices(33, 'pan', pan, { ...is(1, 2, 3) }), ...voices(36, 'level', level, { ...is(1, 2, 3) }),
  [39, 'Balance', balance, { ...is(1, 2, 3), help: 'D: direct sound, E: effect' }], [40, 'Total level', level, is(1, 2, 3)],
  ...range(3).flatMap((v) => range(12).map((n) => [0x29 + 3 * n + v, NOTES[n], range(49).map((x) => { const s = x - 24, out = n + s; return [x, `${NOTES[((out % 12) + 12) % 12]} (${signed(s)})`]; }), {
    ...is(1, 3), group: `User scale, voice ${v + 1}`, relayout: true, generator: false, send: (_x, ctx, d) => change(ctx, d, SCALE + 3 * n, 3),
  }])),
]);

// ------------------------------------------------------------------ delay, chorus, tremolo / pan, reverb
export const TEMPO_IN = list('FIXED', 'CTL-1', 'CTL-2', 'FC-200 CTL', ...CC);
effect(10, 'delay', 'space', 'DELAY', [SW, [1, 'Mode', kinds('NORMAL', 'TEMPO')],
  [2, 'Tempo in', { options: TEMPO_IN, control: 'list', relayout: true }, { ...is(1, 1), help: 'FIXED: the tempo set here. Else: what taps it' }],
  [3, 'Tempo', { nibbles: 2, ...num(0, 250, { add: 50 }) }, { when: (g) => g(1) === 1 && g(2) === 0 }],
  [5, 'Time C', { ...pair(10, 5), ...num(1, 2000, { unit: 'ms' }) }, is(1, 0)], [11, 'Interval C', DELAY_INTERVAL.map(([v, t]) => [v, `♩ × ${t}`]), { ...is(1, 1), help: 'The time in beats of the tempo' }],
  [7, 'Time L', { ...pair(10, 7), ...percent }, { help: 'Percent of time C' }], [9, 'Time R', { ...pair(10, 9), ...percent }, { help: 'Percent of time C' }],
  [12, 'Feedback', level], [13, 'Level C', level], [14, 'Level L', level], [15, 'Level R', level], [16, 'High damp', num(0, 50, { add: -50 })], [17, 'Hi cut', HI_CUT], [18, 'Smooth', ONOFF, { help: 'No jumps when the time changes' }], [19, 'Effect level', level], [20, 'Direct level', level]]);
effect(11, 'cho', 'space', 'CHORUS', [SW, [1, 'Mode', list('MONO', 'STEREO')], [2, 'Rate', level], [3, 'Depth', level], [4, 'Pre delay', num(0, 100, { step: 0.5, unit: 'ms', digits: 1 })], [5, 'Low cut', LOW_CUT], [6, 'Hi cut', HI_CUT], [7, 'LFO wave', list(...range(11).map((i) => `tri${10 - i}:sin${i}`)), { help: 'From triangle to sine' }], [8, 'Effect level', level]]);
effect(12, 'trem', 'space', 'TREM/PAN', [SW, [1, 'Mode', list('TREMOLO, smooth', 'TREMOLO, abrupt', 'PAN, smooth', 'PAN, abrupt')], [2, 'Rate', level], [3, 'Depth', level], [4, 'Balance', pan]]);
effect(13, 'rev', 'space', 'REVERB', [SW, [1, 'Type', list('ROOM1', 'ROOM2', 'HALL1', 'HALL2', 'PLATE')], [2, 'Time', num(1, 100, { step: 0.1, unit: 'sec', digits: 1 })], [3, 'Pre delay', num(0, 100, { unit: 'ms' })], [4, 'Low cut', LOW_CUT], [5, 'Hi cut', HI_CUT], [6, 'Diffusion', num(0, 10)], [7, 'Effect level', level], [8, 'Direct level', level]]);

// ------------------------------------------------------------------ control assignments
const NAMES = { comp: 'COMP', wah: 'WAH', dist: 'OD/DIST', pre: 'PREAMP', loop: 'LOOP', eq: '3BAND EQ', sp: 'SP.SIM', ns: 'NS', mod: 'MOD', delay: 'DELAY', cho: 'CHORUS', trem: 'TREM/PAN', rev: 'REVERB' };
const byKey = new Map(params.map((p) => [p.key, p]));
const CENTS = num(0, 4800, { add: -2400, plus: true });
/** What a control can change, by the unit's own numbers 1-133: [text, the parameter whose values it takes, its own values]. */
export const TARGETS = [['Not assigned', null], ['Output level', 'level']];
const block = (key, offsets, texts = {}) => offsets.forEach((at) => { const p = byKey.get(`${key}_${at}`); TARGETS.push([`${NAMES[key]}: ${texts[at] ?? (at ? p.label : 'On/Off')}`, p.key, at >= 23 && at <= 25 && key === 'mod' ? CENTS : null]); });
block('comp', range(8)); block('wah', [0, 1, 6, 2, 3, 4, 5, 10, 11, 12], { 2: 'Pedal frequency', 3: 'Auto polarity', 4: 'Auto sensitivity', 5: 'Auto manual', 10: 'Auto rate', 11: 'Auto depth' }); block('dist', range(6)); block('pre', range(10));
block('loop', range(4), { 1: 'Level', 2: 'Return' }); block('eq', range(7)); block('sp', range(5)); block('ns', [0, 1, 2, 4]);
block('mod', [0, 1, 8, 9, 10, 11, 14, 16, 2, 13, 22, 23, 24, 25, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 3, 4, 19, 20, 21, 5, 6, 7, 17], {
  14: 'Flanger separation', 16: 'Flanger gate', 2: 'Phaser stages', 13: 'Phaser step', 22: 'P.Shifter type', 23: 'P.Shifter pitch 1', 24: 'P.Shifter pitch 2', 25: 'P.Shifter pitch 3', 29: 'Harmonist key', 30: 'Harmonist interval 1', 31: 'Harmonist interval 2', 32: 'Harmonist interval 3',
  3: 'Vibrato trigger', 4: 'Vibrato rise time', 19: 'Ring mod frequency', 20: 'Ring mod effect level', 21: 'Ring mod direct level', 5: 'Humanizer type', 6: 'Humanizer vowel 1', 7: 'Humanizer vowel 2', 17: 'Humanizer trigger' });
block('delay', range(3).slice(0, 2)); for (const at of [5, 7, 9]) block('delay', [at]); block('delay', [3, 11]); block('delay', [7, 9], { 7: 'Interval L', 9: 'Interval R' }); block('delay', [12, 13, 14, 15, 16, 17, 18, 19, 20]);
block('cho', range(9)); block('trem', range(5)); block('rev', range(9));
TARGETS.push(['Bypass', null, { options: ONOFF }], ['Tuner', null, { options: ONOFF }]);
const FREE = { min: 0, max: 100, format: String };
/** The values of a target: range and texts of the parameter it changes. */
export function targetValues(t) {
  const [, key, own] = TARGETS[t] ?? TARGETS[0];
  if (own) return own.options ? { min: 0, max: own.options.at(-1)[0], options: own.options } : { ...own, options: undefined };
  if (!key) return { ...FREE, options: undefined };
  const p = byKey.get(key), options = /^mod_3[012]$/.test(key) ? INTERVALS : p.options;
  if (options) return { min: options[0][0], max: options.at(-1)[0], options, format: undefined, parse: undefined };
  const tempo = key === 'delay_3'; // counts 50-300 here
  return tempo ? { ...num(50, 300), options: undefined } : { min: p.min, max: p.max, format: p.format, parse: p.parse, options: undefined };
}
export const SOURCES = list('EXP PEDAL', 'CONTROL 1', 'CONTROL 2', 'FC-200 EXP', 'FC-200 CTL', ...CC);
const effectOf = (t) => (TARGETS[t][0].includes(':') ? TARGETS[t][0].split(':')[0] : t ? 'Unit' : 'Not assigned');
const GROUPS = [...new Set(TARGETS.map((_, t) => effectOf(t)))], members = GROUPS.map((g) => TARGETS.map((_, t) => t).filter((t) => effectOf(t) === g));
for (let n = 0; n < 4; n++) {
  const at = 26 + 10 * n, key = `ctl${n + 1}`, base = { section: 'control', group: `Assign ${n + 1}`, generator: false }, used = (d) => targetOf(d) > 0;
  const targetOf = (d) => Math.min(133, d[at] * 16 + d[at + 1]), two = (o) => ({ offset: at + o, size: 2, get: (d) => d[at + o] * 128 + d[at + o + 1], set: (d, v) => { d[at + o] = v >> 7; d[at + o + 1] = v & 127; } });
  const all = (_v, ctx, d) => [change(ctx, d, at, 2), change(ctx, d, at + 2, 2), change(ctx, d, at + 4, 2)];
  // as on the unit: a new target starts with its whole range
  const setTarget = (d, t) => { if (targetOf(d) === t) return; d[at] = t >> 4; d[at + 1] = t & 15; const v = targetValues(t); two(2).set(d, v.min); two(4).set(d, v.max); };
  const ends = (d) => { const v = targetValues(targetOf(d)); return used(d) ? { ...v, control: v.options ? 'list' : v.max > 400 ? 'number' : undefined } : { hidden: true }; };
  add({ ...base, key: `${key}_group`, label: 'Changes', offset: at, size: 2, options: GROUPS.map((g, i) => [i, g]), control: 'list', relayout: true, get: (d) => GROUPS.indexOf(effectOf(targetOf(d))), set: (d, g) => { if (GROUPS.indexOf(effectOf(targetOf(d))) !== g) setTarget(d, members[g][0]); }, send: all });
  add({ ...base, key: `${key}_target`, label: 'Target', offset: at, size: 2, options: TARGETS.map((t, i) => [i, t[0]]), control: 'list', relayout: true, get: targetOf, set: setTarget, send: all, dynamic: (d) => (used(d) ? { options: members[GROUPS.indexOf(effectOf(targetOf(d)))].map((t) => [t, TARGETS[t][0].replace(/^.*?: /, '')]) } : { hidden: true }) });
  add({ ...base, key: `${key}_min`, label: 'Min', ...two(2), min: 0, max: 4800, help: 'The value when the control is at its lowest or off', dynamic: ends, send: (_v, ctx, d) => change(ctx, d, at + 2, 2) });
  add({ ...base, key: `${key}_max`, label: 'Max', ...two(4), min: 0, max: 4800, help: 'The value when the control is at its highest or on. Below Min: it works the other way round', dynamic: ends, send: (_v, ctx, d) => change(ctx, d, at + 4, 2) });
  const when = { dynamic: (d) => (used(d) ? {} : { hidden: true }) }, one = (o) => ({ offset: at + o, send: (_v, ctx, d) => change(ctx, d, at + o, 1) });
  add({ ...base, key: `${key}_source`, label: 'Source', ...one(6), options: SOURCES, control: 'list', ...when });
  add({ ...base, key: `${key}_mode`, label: 'Switch', ...one(7), options: list('NORMAL', 'TOGGLE'), control: 'list', help: 'NORMAL: on while the switch is held. TOGGLE: each press changes over', ...when });
  // the unit keeps Active from at or below Active to: each pulls the other along
  const travel = (o, other, reach) => ({ offset: at + o, min: 0, max: 127, help: 'The part of the control\'s travel that is used', get: (d) => d[at + o], set: (d, v) => { d[at + o] = v; d[at + other] = reach(d[at + other], v); }, send: (_v, ctx, d) => [change(ctx, d, at + 8, 1), change(ctx, d, at + 9, 1)], relayout: true, ...when });
  add({ ...base, key: `${key}_lo`, label: 'Active from', ...travel(8, 9, Math.max) });
  add({ ...base, key: `${key}_hi`, label: 'Active to', ...travel(9, 8, Math.min) });
}
export const PARAMS = params;
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'drive', label: 'Drive' }, { key: 'tone', label: 'Tone' }, { key: 'mod', label: 'Modulation' }, { key: 'space', label: 'Delay, reverb' }, { key: 'control', label: 'Assigns' }];

// ------------------------------------------------------------------ name
export const NAME = 14, CHARS = 12;
/** Codes 16-1F are symbols of the unit's own display; only 1A (II, as in MS1959) is known by its use. */
export const SYMBOLS = { 0x16: '␖', 0x17: '␗', 0x18: '␘', 0x19: '␙', 0x1a: 'Ⅱ', 0x1b: '␛', 0x1c: '␜', 0x1d: '␝', 0x1e: '␞', 0x1f: '␟', 0x7e: '→', 0x7f: '←' };

// ------------------------------------------------------------------ a patch to start from
/** All effects off, plain settings (made here, not a factory sound). */
export function blank() {
  const d = new Uint8Array(SIZE); d[0] = 100; d.set(range(13, 1), CHAIN); d.fill(32, NAME, NAME + CHARS); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), NAME);
  const put = (key, v) => writeParam(d, byKey.get(key), v);
  for (const p of params) if (/ level( [CLR])?$|^Level|^Mic level|^Total level/i.test(p.label) && p.max === 100) writeParam(d, p, 100);
  for (const [k, v] of Object.entries({ comp_2: 50, comp_3: 50, comp_4: 50, comp_5: 50, comp_6: 50, wah_2: 50, wah_3: 1, wah_4: 50, wah_5: 50, wah_6: 50, wah_7: 1, wah_9: 100, wah_10: 50, wah_11: 50, wah_12: 50, dist_2: 50, dist_3: 50, dist_4: 50, dist_5: 50, pre_2: 50, pre_3: 50, pre_4: 50, pre_5: 50, pre_6: 0, pre_7: 50, pre_9: 1, eq_1: 20, eq_2: 10, eq_3: 20, eq_4: 1, eq_5: 20, eq_6: 20, sp_2: 1, sp_4: 0, ns_1: 30, ns_2: 30, mod_2: 2, mod_3: 2, mod_4: 50, mod_7: 2, mod_8: 40, mod_9: 50, mod_10: 50, mod_11: 100, mod_14: 100, mod_17: 1, mod_21: 100, mod_22: 1, mod_23: 24, mod_24: 24, mod_25: 24, mod_26: 50, mod_27: 50, mod_28: 50, mod_33: 50, mod_34: 50, mod_35: 50, mod_37: 0, mod_38: 0, mod_39: 50, delay_3: 70, delay_5: 400, delay_7: 50, delay_9: 100, delay_11: 6, delay_12: 25, delay_14: 0, delay_15: 0, delay_16: 50, delay_17: 15, delay_18: 1, delay_19: 50, cho_1: 1, cho_2: 40, cho_3: 50, cho_4: 10, cho_6: 15, cho_8: 80, trem_2: 60, trem_3: 50, trem_4: 50, rev_1: 2, rev_2: 20, rev_3: 20, rev_5: 15, rev_6: 10, rev_7: 40 })) put(k, v);
  d[INTERVAL] = 16; d[INTERVAL + 1] = 18; d[INTERVAL + 2] = 21; range(3).forEach((v) => fill(d, v));
  for (let n = 0; n < 4; n++) { d[26 + 10 * n + 5] = 100; d[26 + 10 * n + 9] = 127; }
  return d;
}
/** The plain part of a patch: every value inside its range, every effect once in the chain. */
export function fit(src) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d.set(chainOf(d), CHAIN);
  for (let i = NAME; i < NAME + CHARS; i++) if (d[i] < 0x16 || d[i] > 0x7f) d[i] = 32;
  for (const p of params) { if (/^(chain|ctl\d_(group|target))|^mod_(29|3[012])$/.test(p.key)) continue; const lim = p.key.startsWith('ctl') && /_(min|max)$/.test(p.key) ? targetValues(readParam(d, params.find((x) => x.key === p.key.replace(/_.*/, '_target')))) : p, vals = lim.options ? [lim.options[0][0], lim.options.at(-1)[0]] : [lim.min, lim.max], v = p.nibbles || p.get ? readParam(d, p) : d[p.offset], w = Math.max(vals[0], Math.min(vals[1], v)); if (w !== v) writeParam(d, { ...p, options: undefined, min: vals[0], max: vals[1] }, w); }
  for (let n = 0; n < 4; n++) if (d[26 + 10 * n] * 16 + d[27 + 10 * n] > 133) { d[26 + 10 * n] = 0; d[27 + 10 * n] = 0; }
  for (let n = 0; n < 4; n++) { const o = 34 + 10 * n; d[o + 1] = Math.min(127, d[o + 1]); d[o] = Math.min(d[o], d[o + 1]); }
  d[KEY] = Math.min(23, d[KEY]); for (const v of [0, 1, 2]) d[INTERVAL + v] = Math.min(28, d[INTERVAL + v]);
  return d;
}

// ------------------------------------------------------------------ system settings
const JACK = list('NUMBER UP', 'NUMBER DOWN', 'BYPASS', 'TUNER', 'ASSIGNABLE');
export const patchLabel = (n) => `${n + 1}${n < 100 ? '' : ' (preset)'}`;
const PATCHES = { object: 'patch', values: range(200), label: patchLabel, slot: (v) => [v < 100 ? 0 : 1, v % 100] };
const two = (at, lo, hi) => ({ offset: at, size: 2, min: lo, max: hi, get: (d) => d[at] * 16 + d[at + 1], set: (d, v) => { d[at] = v >> 4; d[at + 1] = v & 15; } });
const minus1 = (p) => ({ ...p, get: (d) => Math.max(0, p.get(d) - 1), set: (d, v) => p.set(d, v + 1) });
const sys = (key, label, group, at, v, extra = {}) => ({ key, label, group, section: 'set', offset: at, ...(Array.isArray(v) ? { options: v, control: v === ONOFF ? 'switch' : 'list' } : v), ...extra });
export const SYSTEM_PARAMS = [
  sys('pitch', 'Tuner pitch', 'Tuner', 0, range(11).map((i) => [i, `A = ${435 + i}Hz`])), sys('strings', 'String names', 'Tuner', 1, list('DISPLAY OFF', 'DISPLAY ON', 'DISPLAY ON (♭)', 'DISPLAY ON (♭♭)'), { help: '♭: strings tuned a semitone down. ♭♭: a whole tone down' }), sys('tuner', 'Tuner level', 'Tuner', 2, num(0, 100, { zero: 'MUTE' })),
  sys('output', 'Output type', 'Output', 3, list('GTR AMP (COMBO)', 'GTR AMP (STACK)', 'Power AMP (COMBO)', 'Power AMP (STACK)', 'LINE'), { help: 'What the output goes to' }), sys('speaker', 'Speaker simulator', 'Output', 4, list('PATCH', 'ALWAYS OFF', 'ALWAYS ON')),
  sys('ns', 'NS threshold', 'Output', 5, gain, { help: 'Added to the noise suppressor of every patch' }), sys('reverb', 'Reverb level', 'Output', 6, { ...two(6, 0, 200), ...num(0, 200, { unit: '%' }) }, { help: 'Scales the reverb of every patch' }),
  sys('ctl1', 'Control 1 jack', 'Controls', 8, JACK), sys('ctl2', 'Control 2 jack', 'Controls', 9, JACK),
  sys('from', 'Number up/down from', 'Controls', 10, { ...minus1(two(10, 0, 199)), ...programList(PATCHES), control: 'list' }), sys('to', 'Number up/down to', 'Controls', 12, { ...minus1(two(12, 0, 199)), ...programList(PATCHES), control: 'list' }),
  sys('hold', 'Assign hold', 'Controls', 14, ONOFF, { help: 'ON: controls keep their value when the patch changes' }), sys('bypass', 'Bypass mode', 'Controls', 15, list('BYPASS', 'MUTE')),
  sys('contrast', 'LCD contrast', 'Display and MIDI', 16, num(0, 15)), sys('channel', 'MIDI channel', 'Display and MIDI', 17, range(16).map((i) => [i, String(i + 1)])), sys('omni', 'Omni mode', 'Display and MIDI', 18, list('OMNI OFF', 'OMNI ON'), { help: 'ON: program changes and controllers on every channel' }),
  ...range(MAP).map((i) => ({ key: `map${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: `map${i >> 6}`, ...minus1(two(SYSTEM + 2 * i, 0, 199)), ...programList(PATCHES), control: 'list' })),
];
export const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'map0', label: 'Program changes 1-64' }, { key: 'map1', label: 'Program changes 65-128' }];
export function initSystem() {
  const d = new Uint8Array(SYSTEM_SIZE); d.set([5, 0, 0, 0, 0, 20, 6, 4, 4, 4, 0, 1, 12, 8, 0, 0, 15, 0, 1]);
  range(MAP).forEach((i) => d.set([(i + 1) >> 4, (i + 1) & 15], SYSTEM + 2 * i));
  return d;
}
