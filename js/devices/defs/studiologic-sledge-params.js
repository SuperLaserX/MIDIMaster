// Studiologic Sledge, OS 2.5: the parameters of a sound and the settings, named as on the front panel and shown as on its display
// (tests/studiologic-sledge-emu.test.js compares them with the panel's own program). "Not used": no effect on the sound in its OS.
// docs/devices/studiologic-sledge.md has the bytes.

import { programChoices } from '../generic/program-list.js';
import { SOUND, GLOBAL, SOUNDS, COUNT, AT, soundSlot } from './studiologic-sledge-codec.js';
import { TYPE as Q, list, count, bits, rowParams, nameChars, whole, key, tempo } from './waldorf-microq-params.js';
import { SOUND_PARAMS as BLOFELD, CATEGORIES } from './waldorf-blofeld-params.js';

export { CATEGORIES };

// ------------------------------------------------------------------ values
const signed = (v) => (v < 64 ? String(v - 64) : `+${v - 64}`);
const percent = (v) => String(Math.round((v * 100) / 127));
/** -100 to +100, as the display's table has it. */
const ODD = { 0: -100, 65: 1, 67: 4, 68: 6, 127: 100 };
const detune = (v) => { const n = ODD[v] ?? Math.floor((v * 200 - 1) / 127) - 100; return n < 0 ? String(n) : `+${n}`; };
const onoff = Q.onoff;
const TYPE = {
  ...Q, s: { min: 0, max: 127, format: signed }, semi: { min: 52, max: 76, format: signed, unit: ' st' }, pct: { min: 0, max: 127, format: percent }, detune: { min: 0, max: 127, format: detune },
  oct: { options: ['128\'', '64\'', '32\'', '16\'', '8\'', '4\'', '2\'', '1\'', '1/2\''].map((t, i) => [16 + 12 * i, t]) },
};
const shown = (p) => ({ hidden: false, ...p });
const HIDE = { hidden: true };

// ------------------------------------------------------------------ oscillators
export const [WAVETABLE, SAMPLE] = [5, 6];
const SHAPES = ['Square', 'Pulse', 'Saw', 'Triangle', 'Sine', 'Wavetable', 'Sample'];
const TABLES = 67;
const numbered = (word) => Array.from({ length: TABLES }, (_, i) => [i, `${word} ${i + 1}`]);
const [WAVETABLES, SAMPLES] = [numbered('Wavetable'), numbered('Sample')];
/** What the Pulse Width knob does depends on the shape: the FM comes from the oscillator before. */
const width = (shape, n) => ({
  ...TYPE.pct,
  dynamic: (d) => {
    const s = d[shape];
    if (s === 1) return shown({ label: 'Pulse Width' });
    if (n === 1) return s === WAVETABLE ? shown({ label: 'Wave Start' }) : HIDE;
    return s === 3 || s === 4 ? shown({ label: `FM by OSC ${n - 1}` }) : HIDE;
  },
});
const osc = (b, n) => [
  [b + 7, 'Shape', list(SHAPES.slice(0, n === 1 ? 7 : 5)), n === 1 ? 'Sample: the unit needs the sample licence and samples' : ''], [b, 'Octave', 'oct'], [b + 1, 'Semitone', 'semi'],
  ...(n === 1 ? [[14, 'Wavetable', { options: WAVETABLES, dynamic: (d) => (d[8] === WAVETABLE ? shown({ label: 'Wavetable', options: WAVETABLES }) : d[8] === SAMPLE ? shown({ label: 'Sample', options: SAMPLES }) : HIDE) }]] : []),
  [b + 8, 'Pulse Width', width(b + 7, n)], [b + 2, 'Detune', 'detune', n === 1 ? 'Not on the panel' : ''], [b + 15, 'Brilliance', 'u', 'Not on the panel. Mostly for Square, Pulse and Wavetable'],
  ...(n === 2 ? [[49, 'Sync', onoff, 'To OSC 3']] : []),
];
/** Single or Multiple: the panel sets both envelopes together. */
export const TRIGGER_AT = 196;
const trigger = { ...list(['Multiple', 'Single']), offset: TRIGGER_AT, whole: true, get: (d) => d[TRIGGER_AT] & 1, set: (d, v) => { d[TRIGGER_AT] = d[208] = v; }, with: [TRIGGER_AT, 208] };

// ------------------------------------------------------------------ modulation: a destination is up to three slots of the engine
export const LFOS = [160, 172, 184];
const SLOT = 261; // three slots for each LFO: source, destination, amount
const TARGETS = [[1], [4], [7], [3, 6, 9], [30], [20], [1, 4], [1, 7], [4, 7], [1, 4, 7]];
const DESTINATIONS = [[0, 'OSC 1'], [1, 'OSC 2'], [2, 'OSC 3'], [6, 'OSC 1+2'], [7, 'OSC 1+3'], [8, 'OSC 2+3'], [9, 'OSC 1+2+3'], [3, 'PWM / Wave / FM'], [4, 'Volume'], [5, 'Cutoff']];
/** Writes the slots of LFO i as the unit does after a change of its destination or depth; a dump must bring them. */
export function route(d, i) {
  const [target, depth] = [TARGETS[d[LFOS[i] + 8]] ?? [], d[LFOS[i] + 9]];
  for (let k = 0; k < 3; k++) { const at = SLOT + 9 * i + 3 * k; d[at + 1] = target[k] ?? 0; d[at + 2] = k < target.length ? depth : 64; }
}
const routed = (b, i) => ({ offset: b, whole: true, get: (d) => d[b], set: (d, v) => { d[b] = v; route(d, i); } });
const lfo = (b, i) => [
  [b, 'Shape', list(['Sine', 'Triangle', 'Square', 'Saw', 'Ramp', 'S&H'])], [b + 1, 'Speed', 'u'], [b + 8, 'Destination', { options: DESTINATIONS, ...routed(b + 8, i) }], [b + 9, 'Depth', { ...TYPE.s, ...routed(b + 9, i) }],
  ...(i === 1 ? [[b + 10, 'Keytrack', 'track', 'Not on the panel']] : []),
];

// ------------------------------------------------------------------ effects
const when = (b, types, p) => ({ ...p, dynamic: (d) => (types.includes(d[b]) ? shown() : HIDE) });
const [FX1, FX2] = [128, 144];
const u = TYPE.u;

// ------------------------------------------------------------------ split and layer
const LAYER = 127;
const FIRST_SPLIT = 60;
const isSplit = (d) => d[AT.dual] > 0 && d[AT.dual] < LAYER;
const at = (v) => [Math.floor(v / COUNT), v % COUNT];
export const SOUND_LIST = { object: 'sound', count: SOUNDS, label: (v) => soundSlot(...at(v)), slot: at };
/** The place of the second sound: [bank, number]. */
export const secondOf = (d) => at(Math.min(SOUNDS - 1, COUNT * (d[AT.second] & 7) + d[AT.second + 1]));
const second = {
  get: (d) => { const [b, n] = secondOf(d); return COUNT * b + n; }, set: (d, v) => { [d[AT.second], d[AT.second + 1]] = at(v); },
  picks: true, options: programChoices(null, SOUND_LIST), dynamic: (d, ctx) => (d[AT.dual] ? shown({ options: programChoices(ctx, SOUND_LIST) }) : HIDE), with: [AT.second, AT.second + 1],
};
const splitKeys = Array.from({ length: LAYER - 1 }, (_, i) => [i + 1, key.format(i + 1)]);
const dual = [
  ['mode', 'Mode', { ...list(['Single', 'Split', 'Layer']), offset: AT.dual, get: (d) => (d[AT.dual] === LAYER ? 2 : d[AT.dual] ? 1 : 0), set: (d, v) => { d[AT.dual] = v === 2 ? LAYER : v ? (isSplit(d) ? d[AT.dual] : FIRST_SPLIT) : 0; } }],
  [AT.dual, 'Split Key', { options: splitKeys, dynamic: (d) => (isSplit(d) ? shown() : HIDE) }, 'The highest key of the second sound'], [AT.second, 'Second Sound', second],
];

// ------------------------------------------------------------------ a sound
const clock = (offset) => ({ options: BLOFELD.find((p) => p.offset === offset).options });
const level = (n, name) => [[n, name, 'u'], [n + 1, `${name} On`, onoff]];
const env = (b) => [[b + 3, 'Attack', 'u'], [b + 5, 'Decay', 'u'], [b + 6, 'Sustain', 'u'], [b + 9, 'Release', 'u']];
const GROUPS = [
  ['osc', 'OSC 1', osc(1, 1)], ['osc', 'OSC 2', osc(17, 2)], ['osc', 'OSC 3', osc(33, 3)],
  ['mix', 'Mixer', [...level(61, 'OSC 1'), ...level(63, 'OSC 2'), ...level(65, 'OSC 3'), ...level(67, 'Noise'), [69, 'Noise Colour', { ...u, format: (v) => `${v} ${v > 64 ? 'pink' : 'white'}` }]]],
  ['mix', 'Mode', [['mono', 'Voices', { ...list(['Poly', 'Mono']), ...bits(58, 0x0f, 0) }], ['trigger', 'Trigger', trigger], ['uni', 'Unisono', { ...list(['off', ...Array.from({ length: 7 }, (_, i) => `${i + 2} voices`)]), ...bits(58, 0x70, 4) }, 'Not on the panel'],
    [59, 'Unisono Detune', { ...u, dynamic: (d) => (d[58] & 0x70 ? shown() : HIDE) }, 'Not on the panel'], [53, 'Glide', onoff], [57, 'Glide Rate', 'u']]],
  ['filter', 'Filter', [[77, 'Type', list(['Bypass', 'LP 24dB', 'LP 12dB', 'BP 24dB', 'BP 12dB', 'HP 24dB', 'HP 12dB', 'Notch 24dB', 'Notch 12dB', 'Comb+', 'Comb-', 'PPG LP']), 'The panel has the LP, BP and HP types'],
    [78, 'Cutoff', 'u'], [80, 'Resonance', 'u'], [81, 'Drive', 'u'], [82, 'Drive Curve', { options: BLOFELD.find((p) => p.offset === 82).options }, 'Not on the panel'], [86, 'Keytrack', 'u'], [87, 'Env Amount', 's']]],
  ['filter', 'Filter Envelope', env(196)], ['filter', 'Amp Envelope', env(208)], ['filter', 'Amplifier', [[122, 'Velocity', 'u'], [121, 'Volume', 'u', 'Not on the panel']]],
  ['lfo', 'LFO 1', lfo(LFOS[0], 0)], ['lfo', 'LFO 2', lfo(LFOS[1], 1)], ['lfo', 'Wheel', lfo(LFOS[2], 2)],
  ['fx', 'Effect 1', [[FX1, 'Type', list(['off', 'Chorus', 'Flanger', 'Phaser'])], [FX1 + 2, 'Rate', when(FX1, [1, 2, 3], u)], [FX1 + 3, 'Depth', when(FX1, [1, 2, 3], TYPE.pct)], [FX1 + 1, 'Mix', when(FX1, [1, 2, 3], u), 'Not on the panel']]],
  ['fx', 'Effect 2', [[FX2, 'Type', list(['off', 'Reverb', 'Delay', 'Delay + Reverb'])], [FX2 + 4, 'Delay Time', when(FX2, [2, 3], u)], [FX2 + 1, 'Delay Level', when(FX2, [2, 3], u)], [FX2 + 2, 'Reverb Time', when(FX2, [1, 3], u)], [FX2 + 3, 'Reverb Level', when(FX2, [1, 3], u)]]],
  ['arp', 'Arpeggiator', [[311, 'Mode', list(['off', 'on', 'Latch', 'One Shot']), 'One Shot is not on the panel'], [326, 'Tempo', { ...u, format: tempo, help: 'Beats a minute' }], [314, 'Clock', clock(314)], [315, 'Length', clock(315)], [316, 'Range', { options: count(10).options.map(([v, t]) => [v, `${t} oct`]) }, 'The panel goes to 5'],
    [317, 'Direction', list(['Up', 'Down', 'Alt Up', 'Alt Down'])], [318, 'Sort', list(['as played', 'reversed', 'Key Lo>Hi', 'Key Hi>Lo'])]]],
  ['dual', 'Split and layer', dual],
];
export const SECTIONS = [['osc', 'Oscillators'], ['mix', 'Mixer, mode'], ['filter', 'Filter, amp'], ['lfo', 'Modulation'], ['fx', 'Effects'], ['arp', 'Arpeggiator'], ['dual', 'Split, layer'], ['cat', 'Category']].map(([k, label]) => ({ key: k, label }));
export const LAYOUT = [...GROUPS.map(([, group]) => ({ group })), { group: 'Category' }];
const envelope = (b) => ({ envelope: { times: [b + 3, b + 5, b + 9].map((o) => `s${o}`), levels: [1, `s${b + 6}`, 0], start: 0, sustain: 1 } });
export const GROUP_INFO = {
  'Filter Envelope': envelope(196), 'Amp Envelope': envelope(208),
  Wheel: { note: 'The modulation wheel and the aftertouch bring this LFO in.' },
  'Split and layer': { note: 'A second stored sound: below the split key, or on all keys with this one. "Load the second sound" plays it here at once; the unit loads it itself when you choose the stored sound.' },
  ...Object.fromEntries(['LFO 1', 'LFO 2'].map((g) => [g, { envelope: false }])),
};
export const SOUND_PARAMS = whole(SOUND, 'cat', [
  ...GROUPS.flatMap(([section, group, rows]) => rowParams('s', section, group, rows, TYPE)),
  { key: 's379', offset: AT.category, section: 'cat', group: 'Category', label: 'Category', ...list(CATEGORIES), generator: false }, ...nameChars(AT.name, 16, 'cat'),
], 's');

// ------------------------------------------------------------------ settings
const CHANNELS = Array.from({ length: 16 }, (_, c) => String(c + 1));
const CURVES = ['Mid', 'Low', 'High'];
const PARTS = list(['all', 'lower', 'upper']);
const setting = (offset, group, label, spec, help) => ({ key: `g${offset}`, offset, group, label, ...(typeof spec === 'string' ? TYPE[spec] : spec), ...(help ? { help } : {}) });
export const GLOBAL_PARAMS = whole(GLOBAL, undefined, [
  setting(40, 'Tuning', 'Master Tune', { min: 54, max: 74, format: (v) => String(v + 376), unit: ' Hz' }), setting(41, 'Tuning', 'Transpose', 'semi'),
  setting(50, 'Keyboard', 'Velocity Curve', { options: Array.from({ length: 128 }, (_, v) => [v, CURVES[v] ?? `fixed ${v}`]) }), setting(49, 'Keyboard', 'Bend Range', { options: Array.from({ length: 13 }, (_, v) => [v, `${v} st`]) }),
  setting(54, 'Keyboard', 'Pedal', list(['Volume', 'Modwheel', 'Cutoff'])), setting(57, 'Keyboard', 'Local', onoff),
  setting(36, 'MIDI', 'Channel', list(['omni', ...CHANNELS])), setting(48, 'MIDI', 'Clock', list(['internal', 'external', 'auto'])), setting(44, 'MIDI', 'Send Control', onoff, 'This editor then follows the knobs of the unit'), setting(45, 'MIDI', 'Receive Control', onoff),
  setting(37, 'MIDI', 'Device ID', { min: 0, max: 126, input: 'number' }, 'Not on the panel. If you chose a device ID on the Connect page, change it there too'),
  setting(16, 'Split and layer', 'Auto Dual', onoff, 'Hold a key while you choose another sound: both then play'), setting(18, 'Split and layer', 'Pitch Wheel', PARTS), setting(17, 'Split and layer', 'Hold Pedal', PARTS),
], 'g');

// ------------------------------------------------------------------ controllers: what the panel sends with Send Control on
const CC = '5:57 12:316 13:315 14:311 15:160 16:161 17:168 18:169 19:172 20:173 21:180 22:181 23:184 24:185 25:192 26:193 27:1 28:2 29:3 30:4 31:8 33:9 34:14 35:17 36:18 37:19 38:23 39:24 40:25 41:27 42:33 43:34 44:35 45:39 46:40 47:41 48:43 '
  + '49:49 50:51 51:56 52:61 53:62 54:71 55:72 56:63 57:64 58:65 59:66 60:67 61:68 62:69 65:53 67:117 68:77 69:78 70:80 71:81 72:86 73:87 74:88 75:90 76:92 77:93 78:95 79:128 80:130 81:131 82:101 83:106 84:107 85:108 86:146 87:147 88:144 89:148 '
  + '90:121 91:122 92:124 93:129 94:145 95:199 96:201 97:202 99:58 100:205 101:211 102:213 103:214 104:215 105:216 106:217 107:312 108:314 109:317 110:318 111:319 112:320 113:321 114:322 115:323 116:326 117:240 118:241';
export const CONTROLLERS = new Map(CC.split(' ').map((t) => t.split(':').map(Number)));
export const TRIGGER_CC = 98;
