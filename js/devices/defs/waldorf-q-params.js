// Waldorf Q and Q+, OS 3.02 and 3.54: the parameters of a sound, a multi, a drum map, a pattern and the settings, with the unit's own
// names and texts (tests/waldorf-q-emu.test.js compares them with the OS). Much is as on the Micro Q: waldorf-microq-params.js.

import { programChoices, programList } from '../generic/program-list.js';
import { keyName } from './waldorf-microwave-params.js';
import { FEEDBACKS, NOTES } from './waldorf-microq-data.js';
import { SOURCES, DESTINATIONS, FM_SOURCES, FILTERS, ROOMS } from './waldorf-q-data.js';
import * as Q from './waldorf-microq-params.js';
import { AT, FILTER_TYPES, PATTERN, STEPS, stepAt } from './waldorf-q-codec.js';

export { DRUM_TABS, GROUP_INFO } from './waldorf-microq-params.js';
const { TYPE, LEVEL, list, from, count, bits, setting, cc, CTRL } = Q;
const types = { ...TYPE, src: list(SOURCES), src2: list(['constant', ...SOURCES.slice(1)]), fm: list(FM_SOURCES), filter: list(FILTERS) };
// a change of a filter's type is taken as steps from the type before, along a list in another order: so the whole sound is sent
types.filter.whole = true;

// ------------------------------------------------------------------ effects, by type number
const byName = Object.fromEntries(Q.EFFECTS);
const PERCENT = from(FEEDBACKS);
const FEEDBACK = [6, 'Feedback', PERCENT];
export const EFFECTS = {
  0: ['Bypass', []],
  1: ['Chorus', byName.Chorus],
  2: ['Flanger', [Q.SPEED, Q.DEPTH, FEEDBACK, Q.POLARITY]],
  3: ['Phaser', [Q.SPEED, Q.DEPTH, [7, 'Center', LEVEL], [8, 'Spacing', LEVEL], FEEDBACK, Q.POLARITY]],
  4: Q.delay(FEEDBACK),
  5: ['Overdrive', byName.Overdrive],
  6: ['Five FX', byName['Five FX']],
  7: ['Vocoder', byName.Vocoder],
  8: ['Reverb', byName.Reverb.map((p) => (p[1] === 'Size' ? [2, 'Size', from(ROOMS)] : p))],
  9: ['TapDelay', [[2, 'Delay', from(NOTES)], [3, 'Feedback', PERCENT], [4, 'Swing Factor', PERCENT]]],
  32: ['5.1 Delay', byName['5.1 Delay']],
  33: ['5.1 D.Clk', byName['5.1 D.Clk']],
};
const TAP = 9;
const NUMBERS = Object.keys(EFFECTS).map(Number);
const last = (spec) => spec.max ?? spec.options.at(-1)[0];
/** The rows of effect 1 or 2 at byte b. A new type brings values the old one left too high into its range; so the whole sound is sent. */
const effect = (b, two) => {
  const [[at, label, type], ...rows] = Q.effectRows(EFFECTS, two ? NUMBERS : NUMBERS.filter((t) => t < 32), b, `FX${two ? 2 : 1} Mix`);
  const set = (d, v) => { d[b] = v; for (const [n, , spec] of EFFECTS[v]?.[1] ?? []) d[b + n] = Math.min(d[b + n], last(spec)); };
  return [[at, label, { ...type, get: (d) => d[b], set, whole: true }], ...rows];
};

// The sixteen taps of a TapDelay at byte b, each of level 0-7 and place left, center, right: taps 1-15 in three numbers to the base
// 24, over bytes 5 to 14; tap 16 and FB Ducking in byte 15.
const LAST = 15;
const FIELDS = [[[0, 127, 0], [1, 127, 7], [2, 127, 14], [3, 3, 21]], [[3, 31, 0, 2], [4, 127, 5], [5, 127, 12], [6, 15, 19]], [[6, 7, 0, 4], [7, 127, 3], [8, 127, 10], [9, 63, 17]]];
const POWERS = [24 ** 4, 24 ** 3, 24 ** 2, 24, 1];
const taps = {
  get: (d, b, i) => {
    if (i === LAST) return d[b + 15] & 31;
    const n = FIELDS[Math.floor(i / 5)].reduce((sum, [at, mask, shift, up = 0]) => sum + (((d[b + 5 + at] >> up) & mask) << shift), 0);
    return Math.floor(n / POWERS[i % 5]) % 24;
  },
  set: (d, b, i, v) => {
    if (i === LAST) { d[b + 15] = (d[b + 15] & 0x60) | v; return; }
    const fields = FIELDS[Math.floor(i / 5)];
    const n = fields.reduce((sum, [at, mask, shift, up = 0]) => sum + (((d[b + 5 + at] >> up) & mask) << shift), 0) % (24 * POWERS[0]) + (v - taps.get(d, b, i)) * POWERS[i % 5];
    for (const [at, mask, shift, up = 0] of fields) d[b + 5 + at] = (d[b + 5 + at] & ~(mask << up)) | (((n >> shift) & mask) << up);
  },
};
const PLACES = ['left', 'center', 'right'];
const tapGroup = (n) => `Effect ${n}: taps`;
const tapRows = (b, n, section) => {
  const hidden = (d) => ({ hidden: d[b] !== TAP });
  const part = (key, i, label, spec, get, set) => ({ key: `tap${b}_${key}${i}`, section, group: tapGroup(n), label, ...spec, get, set, whole: true, dynamic: hidden });
  return [...Array.from({ length: 16 }, (_, i) => [
    part('level', i + 1, `Tap ${i + 1} Level`, { min: 0, max: 7 }, (d) => taps.get(d, b, i) & 7, (d, v) => taps.set(d, b, i, (taps.get(d, b, i) & ~7) | v)),
    part('pan', i + 1, `Tap ${i + 1} Pan`, list(PLACES), (d) => taps.get(d, b, i) >> 3, (d, v) => taps.set(d, b, i, (taps.get(d, b, i) & 7) | (v << 3))),
  ]).flat(), { ...part('duck', '', 'FB Ducking', list(['off', '1', '2', '3'])), whole: false, ...bits(b + 15, 0x60, 5) }];
};
const tapLayout = (b, n) => ({ group: tapGroup(n), wide: true, rows: [...Array.from({ length: 16 }, (_, i) => ({ label: `Tap ${i + 1}`, keys: ['level', 'pan'].map((k) => `tap${b}_${k}${i + 1}`) })), { label: '', keys: [`tap${b}_duck`] }] });

// ------------------------------------------------------------------ lists of sounds, drum maps and patterns
const pickSound = (b) => ({ ...Q.pick(b), ...programList(Q.SOUND_LIST) });
const patternChoices = (ctx) => [[0, 'off'], ...programChoices(ctx, { object: 'pattern', values: Array.from({ length: 100 }, (_, i) => i + 1), label: (v) => String(v).padStart(3, '0'), slot: (v) => [0, v - 1] })];
const PATTERN_LIST = { options: patternChoices(null), dynamic: (_d, ctx) => ({ options: patternChoices(ctx) }) };

// ------------------------------------------------------------------ a sound
const GROUPS = [
  ['osc', 'Oscillator 1', Q.osc(1, 1, [])], ['osc', 'Oscillator 2', Q.osc(17, 2, [])], ['osc', 'Oscillator 3', Q.osc(33, 3, [])],
  ['osc', 'Pitch', [[50, 'Pitch Src', 'fast'], [51, 'Pitch Mod', 's'], [52, 'Tune Mode', list(['global', 'tempered'])]]],
  ['osc', 'Glide', [[53, 'Glide', 'onoff'], [56, 'Mode', list(['Portamento', 'Fing.Porta', 'Glissando', 'Fing.Gliss']), 'Fing.: only when notes are tied'], [57, 'GlideRate', 'u']]],
  Q.GROUPS.find((g) => g[1] === 'Voices'),
  ['mix', 'Mixer', Q.MIXER],
  ['filter', 'Filter 1', Q.filter(77, 1)], ['filter', 'Filter 2', Q.filter(97, 2, { ...TYPE.u, help: '0: filter 1 into filter 2; 127: side by side' })],
  Q.GROUPS.find((g) => g[1] === 'Amplifier'),
  ['amp', 'Effect 1', effect(128, false)], ['amp', 'Effect 2', effect(144, true)],
  ...Q.GROUPS.filter((g) => g[0] === 'env' || g[0] === 'lfo'),
  ...Q.matrix(262, 286, 246, DESTINATIONS, 32),
  ['matrix', 'Ctr.Delay', [[310, 'Source', 'src'], [311, 'Ctr.Delay', 'u']]],
  ['arp', 'Arpeggiator', Q.arp(AT.arp)],
  ['more', 'Xphorm', [[125, 'Xphorm Mode', list(['off', 'Modwheel', 'Pressure'])], [126, 'Sound', pickSound(126), 'The sound to change into']]],
  ['more', 'Not on the panel', [...Q.notOnPanel(), [118, 'Filter keys', { options: [[1, 'Filter 1'], [2, 'Filter 2'], [3, 'both']], generator: false }, 'The filters the panel edits'],
    [244, 'Envelope keys', { options: [[1, 'Env 3'], [2, 'Env 4']], generator: false }, 'The envelope the panel edits']]],
];
export const SECTIONS = Q.SECTIONS;
export const LAYOUT = [...Q.layoutOf(GROUPS, 262, 286), tapLayout(128, 1), tapLayout(144, 2)];
export const SOUND_PARAMS = Q.whole(384, 'more', [
  ...GROUPS.flatMap(([section, group, rows]) => Q.rowParams('s', section, group, rows, types)), ...Q.steps(AT.arp), ...tapRows(128, 1, 'amp'), ...tapRows(144, 2, 'amp'), ...Q.nameChars(AT.name, 16, 'more'),
  ...Array.from({ length: 4 }, (_, i) => ({ key: `cat${i + 1}`, offset: AT.category + i, section: 'more', group: 'Name', label: `Category ${i + 1}`, min: 32, max: 127, hidden: true })),
], 's');
const ANALOG = [[12, 'Analog 24db LP'], [13, 'Analog 12db LP']];
export const soundParams = (plus) => (plus ? SOUND_PARAMS.map((p) => (FILTER_TYPES.includes(p.offset) ? { ...p, options: [...p.options, ...ANALOG] } : p)) : SOUND_PARAMS);

// ------------------------------------------------------------------ multi
const MESSAGES = ['Pitchbnd', 'Modwheel', 'Aftertch', 'Sustain', 'Btn. 1&2', 'Prg.Chg'];
/** Bits that switch something off, shown the other way round. */
const enable = (offset, bit) => ({ ...list(['Disable', 'Enable']), control: 'switch', offset, get: (d) => (d[offset] & bit ? 0 : 1), set: (d, v) => { d[offset] = v ? d[offset] & ~bit : d[offset] | bit; } });
const instrument = (b) => [
  ['rx', 'Rx.Stat.', { ...list(['off', 'Local', 'Midi', 'Loc.+Midi']), ...bits(b + 7, 0x03, 0) }, 'What the instrument is played by; Local: the keyboard'],
  ['engine', 'Engine', { ...list(['Play', 'Mute', 'Solo']), ...bits(b + 7, 0x30, 4) }],
  ...Q.instrument(b),
  [11, 'Pattern', PATTERN_LIST, 'The step sequencer', 'Sequencer'], ['tx', 'Tx.Stat.', { ...list(['off', 'Direct', 'Sequencer', 'Seq.+Arp.']), ...bits(b + 7, 0x0c, 2) }, 'What goes to MIDI out', 'Sequencer'],
  ...MESSAGES.map((label, i) => [`msg${i}`, label, enable(b + 16, 1 << i), '', 'MIDI messages']),
];
export const MULTI_PARAMS = Q.multiParams(instrument);

// ------------------------------------------------------------------ drum map
export const DRUM_PARAMS = Q.drumParams(effect, [...tapRows(288, 1, 'amp'), ...tapRows(304, 2, 'amp')]);
export const DRUM_LAYOUT = [...Q.drumLayout(DRUM_PARAMS.filter((p) => !p.group.endsWith('taps'))), tapLayout(288, 1), tapLayout(304, 2)];

// ------------------------------------------------------------------ step sequencer pattern
export const LENGTHS = ['1/64', '1/64T', '1/32', '1/32T', '1/32.', '1/16', '1/16T', '1/16.', '1/8', '1/8T', '1/8.', '1/4', '1/4T', '1/4.', '1/2', '1/2T', '1/2.', '1 Bar', '1.33 Bars', '1.5 Bars', '1.75 Bars', '2 Bars', '2.5 Bars', '2.66 Bars', '3 Bars', '3.5 Bars', '4 Bars'];
const KEY = { min: 0, max: 127, format: keyName, control: 'list' };
const NOTE = { ...KEY, format: (v) => (v ? keyName(v) : 'off') };
const LINE = ['CtrVal1', 'CtrVal2', 'StepLen', 'NoteLen', ...Array.from({ length: 8 }, (_, i) => `Note ${i + 1}`), 'Transpose'];
const STEP = [['Cutoff', TYPE.s], ['Velocity', TYPE.u], ['CtrVal1', TYPE.u], ['CtrVal2', TYPE.s], ['StepLen', list(LENGTHS)], ['NoteLen', list(LENGTHS)], ['Hold', TYPE.onoff]];
const HALF = STEPS / 2;
const half = (i) => Math.floor(i / HALF);
export const PATTERN_TABS = [{ key: 'main', label: 'Pattern' }, ...[0, 1].flatMap((h) => [{ key: `steps${h}`, label: `Steps ${h * HALF + 1}-${(h + 1) * HALF}` }, { key: `notes${h}`, label: `Notes ${h * HALF + 1}-${(h + 1) * HALF}` }])];
const stepGroup = (kind, h) => `${kind} ${h * HALF + 1}-${(h + 1) * HALF}`;
const stepParam = (i, o, label, spec, notes) => ({
  key: `p${stepAt(i) + o}`, offset: stepAt(i) + o, section: `${notes ? 'notes' : 'steps'}${half(i)}`, group: stepGroup(notes ? 'Notes' : 'Steps', half(i)), label: `Step ${i + 1} ${label}`, ...spec, dynamic: (d) => ({ hidden: i > d[1] }),
});
export const PATTERN_PARAMS = Q.whole(PATTERN, 'main', [
  ...[[1, 'Pattern', 'Length', count(STEPS)], [2, 'Transpose', 'Mode', list(['off', 'on', '1 Octave']), 'By the key played'], [3, 'Transpose', 'Key note', KEY, 'This key plays the pattern as it is'], [4, 'Transpose', 'Quantize', list(['Next Step', 'Next Bank', 'Next Cycl'])],
    [5, 'Display', 'Line Parm', { ...list(LINE), ...bits(5, 0x0f, 0) }, 'What the display shows for each step']].map(([offset, group, label, spec, help]) => ({ key: `p${offset}`, offset, section: 'main', group, label, ...spec, ...(help ? { help } : {}) })),
  ...Array.from({ length: STEPS }, (_, i) => [...STEP.map(([label, spec], o) => stepParam(i, o, label, spec)), ...Array.from({ length: 8 }, (_x, k) => stepParam(i, 8 + k, `Note ${k + 1}`, NOTE, true))]).flat(),
  ...Q.nameChars(8, 16, 'main'),
], 'p');
const BARS = LENGTHS.map((l) => l.replace(/ Bars?$/, 'b'));
export const PATTERN_INFO = Object.fromEntries([0, 1].flatMap((h) => [
  [stepGroup('Steps', h), { note: 'What each step plays and sends. Cutoff: added to the filters. Velocity: how hard the step plays. CtrVal1 and 2: the modulation sources Seq. CV1 and Seq. CV2. StepLen: how long until the next step; NoteLen: how long the notes sound (both note values, b = bars). Hold: the notes ring on into the next step.',
    steps: { end: 'p1', height: 56, short: { StepLen: BARS, NoteLen: BARS } } }],
  [stepGroup('Notes', h), { note: 'Up to eight notes on each step, played together; off leaves one out.', steps: { end: 'p1', height: 48 } }],
]));
export const PATTERN_LAYOUT = [{ group: 'Pattern' }, { group: 'Transpose' }, { group: 'Display' }, ...[0, 1].flatMap((h) => [{ group: stepGroup('Steps', h), wide: true }, { group: stepGroup('Notes', h), wide: true }])];

// ------------------------------------------------------------------ settings
const PROGRAM = list(['off', 'Num', 'Num+Bank']);
const KEYS = 'Keyboard';
const CURVES = list([...Q.CURVES, ...Q.FIXED]);
const PEDAL = list(['off', 'Volume', ...CTRL, 'F1 Cutoff', 'F2 Cutoff']);
const FOOT = [list(['off', 'switch Cl', 'toggle Cl', 'switch Op', 'toggle Op']), list(['Sustain', 'Sostenuto', ...CTRL, 'Foot Ctr'])];
const g = setting;
/** The settings; plus: with those the Q+ alone has. */
export const globalParams = (plus) => Q.whole(plus ? 74 : 200, undefined, [
  g(12, 'Tuning', 'Tuning', { min: 54, max: 74, format: (v) => String(v + 376), unit: ' Hz' }), g(13, 'Tuning', 'Transpose', 'semi'),
  g(68, 'Tuning', 'Tune Mode', list(['tempered', 'HMT tonal', 'HMT 3/5', 'HMT3/5ref', 'HMT 3/5/7', 'Import']), 'For sounds with Tune Mode "global"'), g(69, 'Tuning', 'HMT depth', { min: 0, max: 100, unit: '%' }), g(70, 'Tuning', 'HMT MIDI Export', 'onoff'),
  g(44, 'Audio', 'Input Gain', count(4)), g(71, 'Audio', 'Mix In to', list(['off', 'Aux', 'Inst.1 FX', 'Inst.2 FX', 'Inst.3 FX', 'Inst.4 FX', 'Main out', 'Sub1 out', 'Sub2 out'])), g(72, 'Audio', 'Mix Level', 'u'),
  g(20, 'Audio', 'DAC Format (Reboot)', { ...count(4), readOnly: true }, 'Set on the unit only'),
  g(36, 'MIDI', 'Glb.Chnl.', { options: [[0, 'omni'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])] }),
  g(37, 'MIDI', 'SysEx ID', { min: 0, max: 126, input: 'number' }, 'If you chose a device ID on the Connect page, change it there too'),
  g(14, 'MIDI', 'Ctl. Send', list(['off', 'Ctl', 'SysEx', 'Ctl+SysEx']), 'SysEx: this editor follows the panel'), g(15, 'MIDI', 'Ctl. Recv', 'onoff', 'Controllers; changes made here are always taken'),
  g(21, 'MIDI', 'Rx PrgChg', PROGRAM, 'Num+Bank: opening a sound here also shows its number on the unit'), g(46, 'MIDI', 'Tx PrgChg', PROGRAM), g(31, 'MIDI', 'Clock', list(['Internal', 'Send', 'Auto', 'Auto-Thru'])), g(27, 'MIDI', 'Arp. Send', 'onoff'),
  ...(plus ? [g(73, 'MIDI', 'Auto Analog on SysEx', 'onoff', 'On: sounds sent to the unit with a 24dB or 12dB LP get the analog filter')] : []),
  ...CTRL.map((label, i) => g(23 + i, 'Controllers', label, cc(23 + i, 'g'))),
  ...[4, 8].flatMap((b, i) => [['Offset', 's'], ['Gain', 'u'], ['Curve', 'u'], ['Ctrl.', PEDAL]].map(([label, type], o) => g(b + o, `Pedal/CV${i + 1}`, label, type))),
  ...[64, 66].flatMap((b, i) => ['Mode', 'Ctrl.'].map((label, o) => g(b + o, `Footsw${i + 1}`, label, FOOT[o]))),
  g(38, KEYS, 'Local Ctr', 'onoff'), g(41, KEYS, 'On Velocity Curve', CURVES), g(42, KEYS, 'Rel. Velocity Curve', list(['off', ...Q.CURVES, ...Q.FIXED])), g(43, KEYS, 'Pressure Curve', list(Q.CURVES)),
  g(39, 'Display', 'Disp.Time', { min: 1, max: 127, format: Q.popup }), g(40, 'Display', 'Contrast', 'u'),
], 'g');
