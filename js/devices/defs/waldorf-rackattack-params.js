// Waldorf RackAttack, OS 1.03: the parameters of a sound with its pattern, of a program and of the settings, with the OS's
// own names, ranges and texts. See docs/devices/waldorf-rackattack.md.

import { named } from '../../core/model/memmap.js';
import { TEXTS, LABELS, SYNC, FX_SYNC, CLOCKS } from './waldorf-rackattack-data.js';
import { PADS, STEPS, STEPS_AT, soundAt, fxAt, soundRange, padName, two, FX_TYPES, FX_TYPES_34 } from './waldorf-rackattack-codec.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit names it: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
/** An oscillator's pitch: whole tones, 90 is C4. */
export const pitchHz = (v, detune = 0) => 440 * 2 ** ((v - 94.5 + detune / 128) / 6);
const hz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(f < 10 ? 2 : 1)} Hz`);
export const pitchName = (v) => `${NOTES[(v * 2) % 12]}${Math.floor(v / 6) - 11}`;

const text = (k, unit = '') => ({ min: 0, max: 127, format: (v) => `${TEXTS[k][v] ?? v}${unit}` });
const list = (names) => ({ options: named(names) });
const onoff = { options: named(['Off', 'On']), control: 'switch' };
const u = { min: 0, max: 127 };
const key = { min: 0, max: 127, control: 'list', format: keyName };
const MOD_SOURCE = list(['Env 1', 'Env 2', 'LFO 1', 'LFO 2']);
export const CONTROL = ['Velocity', 'Mod wheel', 'Pressure', 'Breath control', 'Foot controller', 'Keytrack'];
const CTRL_SOURCE = list(CONTROL);
const FM_SOURCE = { ...CTRL_SOURCE, dynamic: (d) => (d?.[13] === 31 ? { options: [...CTRL_SOURCE.options, [31, 'Number 31 (factory sounds)']] } : {}) };
export const SHAPES = ['Triangle', 'Sine', 'Square', 'Saw', 'S&H', 'Noise', 'HH Closed', 'HH Open', 'Crash', 'Ext. Left', 'Ext. Right', 'Ext. Mono'];
export const FILTERS = ['Bypass', 'Lowpass', 'Bandpass', 'Highpass', 'Notch', 'Shelving', 'Bell EQ', 'S&H'];
export const LFO_SHAPES = ['Sine', 'Triangle', 'Square', 'Saw', 'Random', 'S&H'];
export const OUTPUTS = ['Mono 1', 'Stereo 1/2', 'Mono 2', 'Mono 3', 'Stereo 3/4', 'Mono 4', 'Mono 5', 'Stereo 5/6', 'Mono 6'];
export const PATTERN_MODES = ['Off', 'On', 'Latch', 'Toggle', 'One shot'];
const CHANNELS = { options: [[0, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]), [17, 'Global']] };
const TRANSPOSE = { min: 16, max: 112, format: (v) => `${v > 64 ? '+' : ''}${v - 64} st` };

export const G = {
  SOUND: 'Sound', O1: 'Oscillator 1', O2: 'Oscillator 2', FM: 'FM', MIX: 'Mixer', MIXMOD: 'Oscillator 2 level', CRACK: 'Crack modulator', FLT: 'Filter', FM1: 'Filter modulation 1', FM2: 'Filter modulation 2',
  AMP: 'Volume', PAN: 'Panning', E1: 'Envelope 1', E2: 'Envelope 2', L1: 'LFO 1', L2: 'LFO 2', OUT: 'Output and effect', TUNED: 'Played by keys', GLIDE: 'Glide', UNI: 'Unison', PAT: 'Pattern', STEPS: 'Steps',
};
const DEEP = 'Reaches far: half way it is still a small change';
const mods = (at, group, amount) => [
  [at, group, 'Mod', text(amount), `By the source beside it${amount === 'MOD' ? `. ${DEEP}` : ''}`], [at + 2, group, 'Mod source', MOD_SOURCE],
  [at + 1, group, 'Control', text(amount), 'By velocity, a controller or the key'], [at + 3, group, 'Control source', CTRL_SOURCE],
];
const osc = (at, group) => [
  [at, group, 'Shape', list(SHAPES), 'Ext.: the audio input'],
  [at + 1, group, 'Pitch', { min: 0, max: 127, format: (v) => `${pitchName(v)} (${hz(pitchHz(v))})` }, 'In whole tones; Detune reaches what is between'],
  [at + 2, group, 'Detune', text('DETUNE', ' ct')],
  [at + 3, group, 'Start', list(['Peak +', 'Peak -', 'Zero', 'Free']), 'Where in the wave a note begins'],
  ...mods(at + 4, group, 'MOD').map(([a, g, l, s, h]) => [a, g, `Pitch ${l.toLowerCase()}`, s, h]),
];
const env = (at, group) => [[at, group, 'Attack', u], [at + 1, group, 'Decay', u], [at + 2, group, 'Sustain', u], [at + 3, group, 'Release', u, '0: the sound ends its decay after the key is up; right for drums'], [at + 4, group, 'Shape', text('SHAPE'), 'The curve of decay and release']];
const speed = (sync) => ({ ...u, dynamic: (d) => ({ hidden: d?.[sync] > 1 }) });

// [byte, group, label, spec, help]
export const SOUND_ROWS = [
  [0, G.SOUND, 'Label', { options: LABELS.map((l, i) => [i, `${String(i).padStart(3, '0')} ${l}`]) }, 'The name the unit shows for this sound'],
  [94, G.SOUND, 'XOR group', list(['Off', '1', '2', '3']), 'A sound of a group silences the others of it, as an open and a closed hi-hat'],
  ...osc(1, G.O1), ...osc(16, G.O2),
  [9, G.FM, 'FM depth', text('DEPTH'), 'Oscillator 2 changes the pitch of oscillator 1'], ...mods(10, G.FM, 'MOD').map(([a, ...r]) => (a === 13 ? [a, r[0], r[1], FM_SOURCE, r[3]] : [a, ...r])),
  [26, G.MIX, 'Oscillator 1', text('MIX')], [27, G.MIX, 'Oscillator 2', text('MIX')], [28, G.MIX, 'Ring modulator', text('MIX')], [29, G.MIX, 'Crack', text('MIX'), 'Chops the sound as a hand clap does'],
  ...mods(30, G.MIXMOD, 'LINEAR'),
  [36, G.CRACK, 'Speed', text('CRACK_SPEED')], [37, G.CRACK, 'Length', { min: 0, max: 49, format: (v) => (v === 49 ? 'Endless' : String(v + 1)) }, 'How many cracks'],
  [38, G.FLT, 'Type', list(FILTERS)], [39, G.FLT, 'Cutoff', u], [40, G.FLT, 'Resonance', u], [41, G.FLT, 'Drive', u], [42, G.FLT, 'Keytrack', text('KEYTRACK')],
  ...mods(43, G.FM1, 'MOD'), ...mods(47, G.FM2, 'MOD'),
  [53, G.AMP, 'Volume', u], ...mods(54, G.AMP, 'LINEAR'),
  [58, G.PAN, 'Pan', { min: 0, max: 127, format: (v) => (v === 64 ? 'Center' : v < 64 ? `Left ${64 - v}` : `Right ${v - 64}`) }], ...mods(59, G.PAN, 'LINEAR'),
  ...env(63, G.E1), ...env(69, G.E2),
  [75, G.L1, 'Speed', speed(77)], [76, G.L1, 'Shape', list(LFO_SHAPES)], [77, G.L1, 'Sync', list(SYNC.map((x) => (x === 'off' ? 'Off' : x === 'key' ? 'Key' : x))), 'Key: starts with each note. A note value follows the tempo, without Speed'], [78, G.L1, 'One shot', onoff, 'Runs once per note, as another envelope'],
  [79, G.L2, 'Speed', speed(81)], [80, G.L2, 'Shape', list(LFO_SHAPES)], [81, G.L2, 'Sync', list(SYNC.map((x) => (x === 'off' ? 'Off' : x === 'key' ? 'Key' : x))), 'Key: starts with each note. A note value follows the tempo, without Speed'],
  [82, G.L2, 'Speed mod', text('LINEAR')], [83, G.L2, 'Mod source', CTRL_SOURCE],
  [85, G.OUT, 'Output', list(OUTPUTS)], [86, G.OUT, 'Effect', list(['FX1', 'FX2', 'FX3', 'FX4'])], [87, G.OUT, 'Effect mix', text('MIX'), '100 %: only the effect is heard'],
  [88, G.TUNED, 'Tuned channel', CHANNELS, 'Plays this sound by key on a channel of its own. The upper 12 sounds are the usual place for it'], [89, G.TUNED, 'Transpose', TRANSPOSE], [90, G.TUNED, 'Low key', key], [91, G.TUNED, 'High key', key],
  [92, G.GLIDE, 'Glide', list(['Off', 'Fingered portamento', 'Glissando', 'Fingered glissando', 'Off (4)']), 'Not on the unit\'s own menus. Fingered: only between tied notes'], [93, G.GLIDE, 'Glide rate', u],
  [96, G.UNI, 'Unison', onoff, 'Not on the unit\'s own menus'], [97, G.UNI, 'Voices', { min: 0, max: 4 }, '0 sounds as 1'],
  [108, G.PAT, 'Pattern', list(PATTERN_MODES), 'On: while the key is held. Latch: until Panic. Toggle: until the same note again. One shot: once'],
  [118, G.PAT, 'Trigger group', list(['Off', 'Trigger A', 'Trigger B', 'Trigger C', 'Triggers A, B, C']), 'The button that starts this pattern with the others of its group'],
  [109, G.PAT, 'Length', { min: 0, max: 127, format: (v) => `${v + 1} step${v ? 's' : ''}`, relayout: true }],
  [110, G.PAT, 'Step', list(CLOCKS), 'The time from step to step'], [111, G.PAT, 'Note length', list(CLOCKS)],
  [112, G.PAT, 'Swing', list(['Off', '58.3 %', '66.6 %', '75.0 %'])], [113, G.PAT, 'Start', list(['At once', 'Next bar', 'Next 1/2', 'Next 1/4', 'Next 1/8', 'Next 1/16'])],
  [114, G.PAT, 'Start from', list(['Current step', 'Step 1']), 'Current step: where the pattern would be had it run all along'],
  [115, G.PAT, 'Velocity 1', { min: 1, max: 127 }, 'Of the steps set to 1'], [116, G.PAT, 'Velocity 2', { min: 1, max: 127 }, 'Of the steps set to 2'], [117, G.PAT, 'Velocity 3', { min: 1, max: 127 }, 'Of the steps set to 3'],
];
// bytes the OS names and never uses, and those it does not name
const UNUSED = { 98: 'Unison detune', 99: 'Unison pan', 100: 'Unison octave', 102: 'Echo', 103: 'Echo clock', 104: 'Echo start velocity', 105: 'Echo velocity change', 106: 'Echo repetitions' };
const SPARE = [14, 15, 24, 25, 34, 35, 51, 52, 68, 74, 84, 95, 101, 107, 119, 120, 121, 122];
const hiddenByte = (offset, label, section) => ({ key: `b${offset}`, offset, group: 'Not used', section, label, min: 0, max: 127, readOnly: true, hidden: true });

const SECTION = (group) => ([G.PAT, G.STEPS].includes(group) ? 'pattern' : [G.OUT, G.TUNED, G.GLIDE, G.UNI].includes(group) ? 'play' : 'sound');
export const SOUND_SECTIONS = [{ key: 'sound', label: 'Sound' }, { key: 'play', label: 'Output and keys' }, { key: 'pattern', label: 'Pattern' }];
const make = ([offset, group, label, spec, help]) => ({ key: `b${offset}`, offset, group, section: SECTION(group), label, ...spec, ...(help ? { help } : {}) });
const LEVELS = named(['Off', '1', '2', '3']);
export const SOUND_PARAMS = [
  ...SOUND_ROWS.map(make),
  ...Array.from({ length: STEPS }, (_, i) => ({ key: `step${i + 1}`, offset: STEPS_AT + i, group: G.STEPS, section: 'pattern', label: `Step ${i + 1}`, options: LEVELS })),
  ...Object.entries(UNUSED).map(([o, l]) => hiddenByte(Number(o), l, 'play')), ...SPARE.map((o) => hiddenByte(o, `Byte ${o}`, 'play')),
];
export const SOUND_LAYOUT = [G.SOUND, G.O1, G.O2, G.FM, G.MIX, G.MIXMOD, G.CRACK, G.FLT, G.FM1, G.FM2, G.AMP, G.PAN, G.E1, G.E2, G.L1, G.L2, G.OUT, G.TUNED, G.GLIDE, G.UNI].map((group) => ({ group })).concat([{ group: G.PAT, wide: true }, { group: G.STEPS, wide: true }]);
const LEVEL_NAMES = ['', '1', '2', '3'];
const stepParams = SOUND_PARAMS.filter((p) => p.group === G.STEPS);
export const SOUND_INFO = {
  [G.STEPS]: { wide: true, note: 'Each step is off or plays with velocity 1, 2 or 3.', pattern: ({ data }) => ({
    length: 16, lanes: Array.from({ length: (data[109] >> 4) + 1 }, (_, k) => ({ label: `${16 * k + 1}-${16 * k + 16}`, kind: 'bar', min: 0, max: 3, zero: 0, names: LEVEL_NAMES, height: 40, steps: stepParams.slice(16 * k, 16 * k + 16), end: () => data[109] + 1 - 16 * k })),
  }) },
};

// ------------------------------------------------------------------ a program
const rowOf = new Map(SOUND_ROWS.map((r) => [r[0], r]));
/** The settings of the 24 sounds the Program page shows in its table, and those of the MIDI channels page. */
export const KIT_COLUMNS = [[0, 'Label'], [53, 'Volume'], [58, 'Pan'], [85, 'Output'], [86, 'Effect'], [87, 'Effect mix'], [94, 'XOR group'], [108, 'Pattern'], [109, 'Length'], [110, 'Step'], [118, 'Trigger group']];
const CHANNEL_COLUMNS = [88, 89, 90, 91];
const padParam = (n, byte) => { const [, , label, spec, help] = rowOf.get(byte); return { key: `s${n}.${byte}`, offset: soundAt(n) + byte, section: `s${n}`, group: 'Sounds', label, ...spec, ...(help ? { help } : {}) }; };
const padList = { dynamic: (d) => (d ? { options: Array.from({ length: PADS }, (_, n) => [n, padName(n, d[soundAt(n)])]) } : {}), options: Array.from({ length: PADS }, (_, n) => [n, two(n + 1)]) };
/** Prg Tempo and Glb Tempo: two bytes, a tenth of a BPM a step. */
export const tempo = (at, first) => ({ offset: at, min: 0, max: 3327, get: (d) => d[at] << 7 | d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; }, size: 2, format: (v) => (v < 2 ? [first, 'Extern'][v] : `${(v / 10).toFixed(1)} BPM`) });
const vel = { min: 1, max: 127 };
const P = 'Program', T = 'Trigger buttons';
const HEAD_PARAMS = [
  { key: 'tempo', group: P, label: 'Tempo', ...tempo(18, 'Global'), help: 'Global: the tempo of the settings. Extern: follows the MIDI clock' },
  { key: 'signature', group: P, label: 'Signature', offset: 29, ...list(['4/4', '3/4', '5/4']) },
  { key: 'plugin', group: P, label: 'Plug-in compatible', offset: 17, ...onoff, help: 'Off: the 24 sounds play from the Map base key up on the global channel. On: as in the Attack plug-in, sounds 13-24 by key on channels 1-12, and every value has a controller' },
  ...['A', 'B', 'C'].flatMap((x, i) => [{ key: `trig${x}`, group: T, label: `Trigger ${x}`, offset: 20 + 2 * i, ...padList }, { key: `vel${x}`, group: T, label: `Trigger ${x} velocity`, offset: 21 + 2 * i, ...vel }]),
  { key: 'velS', group: T, label: 'Selected velocity', offset: 27, ...vel, help: 'Of the button that plays the selected sound' },
  ...[0, 26, 28, ...Array.from({ length: 10 }, (_, i) => 30 + i)].map((o) => ({ ...hiddenByte(o, `Byte ${o}`, 'program'), key: `h${o}` })),
].map((p) => ({ section: 'program', ...p }));

const POLARITY = list(['Positive', 'Negative']);
/** [type, [byte, label, the type's start value, spec, help]...] by name. */
export const FX_PARAMS = {
  Bypass: [],
  Chorus: [[2, 'Speed', 20, u], [3, 'Depth', 64, u], [5, 'Delay', 0, u]],
  Flanger: [[2, 'Speed', 32, u], [3, 'Depth', 64, u], [6, 'Feedback', 64, u], [10, 'Polarity', 1, POLARITY]],
  Phaser: [[2, 'Speed', 5, u], [3, 'Depth', 50, u], [7, 'Center', 80, u], [8, 'Spacing', 0, u], [6, 'Feedback', 64, u], [10, 'Polarity', 0, POLARITY]],
  Overdrive: [[3, 'Drive', 100, u], [4, 'Post gain', 32, u], [7, 'Cutoff', 64, u]],
  Delay: [[5, 'Length', 105, text('DELAY'), 'Used with Sync off'], [12, 'Sync', 4, list(FX_SYNC)], [6, 'Feedback', 50, u], [10, 'Polarity', 0, POLARITY], [7, 'Cutoff', 100, u], [11, 'Auto pan', 1, onoff]],
  'Mod Delay': [[5, 'Time', 32, text('DELAY'), 'Used with Sync off'], [4, 'Sync', 0, list(FX_SYNC)], [6, 'Feedback', 64, text('LINEAR')], [9, 'Spread', 0, text('LINEAR')], [2, 'Speed', 13, text('LFO_RATE')], [3, 'Depth', 0, text('MIX')], [7, 'Lo cut', 0, u], [8, 'Hi cut', 127, u]],
  Reverb: [[7, 'Lo cut', 100, u], [8, 'Hi cut', 0, u], [5, 'Predelay', 0, text('PREDELAY')], [9, 'Diffusion', 100, u], [2, 'Size', 53, text('SIZE')], [3, 'Shape', 64, u], [4, 'Decay', 100, u], [10, 'Damping', 110, u]],
  'Lo-Fi': [[6, 'S&H rate', 127, text('SH_RATE')], [7, 'Overdrive', 20, u], [8, 'Gain', 100, u]],
};
export const fxTypes = (f) => (f < 2 ? FX_TYPES : FX_TYPES_34);
const fxCard = (f) => `FX${f + 1}`;
const fxParams = (f) => {
  const at = fxAt(f);
  return [
    { key: `fx${f + 1}.type`, offset: at, label: 'Type', ...list(fxTypes(f)), relayout: true, fx: f, help: `Also sets the start values of the type${f < 2 ? '' : '. Delay, Mod Delay and Reverb: only on FX1 and FX2'}` },
    { key: `fx${f + 1}.output`, offset: at + 1, label: 'Output', ...list(OUTPUTS) },
    ...fxTypes(f).flatMap((name, t) => FX_PARAMS[name].map(([b, label, , spec, help]) => ({ key: `fx${f + 1}.${name}.${b}`, offset: at + b, label, ...spec, dynamic: (d) => ({ hidden: !!d && d[at] !== t }), ...(help ? { help } : {}) }))),
  ].map((p) => ({ section: 'fx', group: fxCard(f), ...p }));
};
/** The start values of the type effect f has in `d`, written into it; the bytes changed. */
export function fxStart(d, f) {
  const at = fxAt(f);
  return (FX_PARAMS[fxTypes(f)[d[at]]] ?? []).map(([b, , def]) => { d[at + b] = def; return at + b; });
}

const gridSteps = Array.from({ length: PADS }, (_, n) => Array.from({ length: STEPS }, (_, i) => ({ key: `s${n}.step${i + 1}`, offset: soundAt(n) + STEPS_AT + i, section: 'patterns', group: 'Patterns', label: `Sound ${two(n + 1)} step ${i + 1}`, options: LEVELS })));
export const PROGRAM_PARAMS = [
  ...HEAD_PARAMS,
  ...Array.from({ length: PADS }, (_, n) => [...KIT_COLUMNS.map(([b]) => b), ...CHANNEL_COLUMNS].map((b) => padParam(n, b))).flat(),
  ...gridSteps.flat(),
  ...[0, 1, 2, 3].flatMap(fxParams),
];
export const PROGRAM_SECTIONS = [{ key: 'program', label: 'Program' }, { key: 'sounds', label: 'Sounds' }, { key: 'patterns', label: 'Patterns' }, { key: 'fx', label: 'Effects' }];
export const PROGRAM_LAYOUT = [{ group: P }, { group: T }, { group: 'Sounds' }, { group: 'Patterns', wide: true }, ...[0, 1, 2, 3].map((f) => ({ group: fxCard(f) }))];
const lengthOf = (d, n) => d[soundAt(n) + 109] + 1;
export const PROGRAM_INFO = {
  Patterns: {
    wide: true, note: 'A row for each sound: off, or velocity 1, 2 or 3. Every sound has its own length and step time (Sounds). A pattern plays when its mode is not Off.',
    pattern: ({ data }) => {
      const length = Math.ceil(Math.max(...Array.from({ length: PADS }, (_, n) => lengthOf(data, n))) / 16) * 16;
      return { length, lanes: gridSteps.map((all, n) => ({ label: padName(n, data[soundAt(n)]), kind: 'bar', min: 0, max: 3, zero: 0, names: LEVEL_NAMES, height: 24, steps: all.slice(0, length), end: () => lengthOf(data, n), muted: !data[soundAt(n) + 108] })) };
    },
  },
};

// ------------------------------------------------------------------ settings
const sw = onoff;
const HIDDEN = 'Not on the unit\'s own menus';
export const SETTING_PARAMS = [
  [7, 'channel', 'MIDI', 'Global channel', { options: [[0, 'Omni'], ...Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)])] }, 'Omni: takes every channel, sends on 1'],
  [8, 'deviceId', 'MIDI', 'SysEx ID', { min: 0, max: 126, input: 'number' }, 'Tells several units apart. The ID on the Connect page: 127 reaches every unit'],
  [13, 'baseKey', 'MIDI', 'Map base key', key, 'The key of sound 01; the others follow it upwards'],
  [18, 'receive', 'MIDI', 'Receive controllers', sw, 'Ctl. Recv. SysEx is taken either way'],
  [20, 'rxProgram', 'MIDI', 'Receive program change', sw],
  [17, 'send', 'Sending', 'Send changes', list(['Off', 'SysEx']), 'Ctl. Send. SysEx: the editor follows the unit\'s knobs'],
  [19, 'txProgram', 'Sending', 'Send program change', sw],
  [16, 'txClock', 'Sending', 'Send MIDI clock', sw],
  [14, 'tempo', 'Tempo and patterns', 'Global tempo', tempo(14, 'Extern'), 'Extern: follows the MIDI clock'],
  [24, 'patterns', 'Tempo and patterns', 'Pattern mode', list(['Enable', 'Disable']), 'Disable: no pattern plays. Enable again after power-on'],
  [9, 'volume', 'Sound', 'Master volume', u],
  [5, 'inputGain', 'Sound', 'Input gain', list(['1 (-8 dB)', '2 (0 dB)', '3 (+10 dB)', '4 (+29 dB)'])],
  [10, 'mixTo', 'Sound', 'Mix input to', list(['Main out', 'Sub out 1', 'Sub out 2', 'Instrument 1 FX', 'Instrument 2 FX', 'Instrument 3 FX', 'Instrument 4 FX', 'FX2 wet']), HIDDEN],
  [11, 'mixLevel', 'Sound', 'Mix input level', u, HIDDEN],
  [4, 'contrast', 'Display', 'LCD contrast', u],
  [2, 'popup', 'Display', 'Popup time', { min: 1, max: 127, format: (v) => seconds(v) }, 'How long a changed value stays on the display'],
  [3, 'label', 'Display', 'Label time', { min: 0, max: 127, format: (v) => (v ? seconds(v) : 'Off') }],
  [21, 'fair', 'More', 'Fair Mode', sw, 'On the unit\'s menu, not in its manual'],
  [22, 'annoyance', 'More', 'Annoyance', { min: 0, max: 127, format: (v) => v.toString(16).toUpperCase().padStart(2, '0') }, 'On the unit\'s menu, not in its manual'],
  [23, 'demo', 'More', 'Demo progkits', list(['From song', 'P40-P43']), 'For the demo song'],
  ...[[0, 'Layout'], [1, 'Byte 1'], [6, 'Tuning'], [12, 'Last program']].map(([o, l]) => [o, `b${o}`, 'Not used', l, { min: 0, max: 127, readOnly: true, hidden: true }]),
].map(([offset, k, group, label, spec, help]) => ({ key: k, offset, group, label, ...spec, ...(help ? { help } : {}) }));
/** The unit's times: 157/128 tenths of a second a step. */
export function seconds(v) { return `${(Math.floor((v * 157 >> 7)) / 10).toFixed(1)} s`; }
export const RANGES_OK = SOUND_ROWS.every(([b, , , s]) => { const [lo, hi] = soundRange(b); return s.options ? s.options[0][0] === lo && s.options.at(-1)[0] === hi : s.min === lo && s.max === hi; });
