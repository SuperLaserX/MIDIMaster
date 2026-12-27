// Roland GAIA 2 (2023): a synthesizer with a wavetable oscillator, two analog style ones and the SH-101 as a second model.
// Built from Roland's MIDI Implementation 1.00, the Reference Manual (version 1.10) and the readable files of update 1.12:
// the parameter table of the tone engine and the preset tones. The program that runs the unit is encrypted: nothing here
// was checked against it, nor on a unit. docs/devices/roland-gaia2.md.

import { noteName } from '../../core/music.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { zencore, nameOf, setName, NAME_LENGTH, ALL_CATEGORIES } from './zencore-layout.js';
import { CATEGORY_IDS } from './zencore-translate.js';
import { sceneBlocks } from './zencore-scene.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { syn0Rows } from './zencore-analog.js';
import { modelTranslator } from './zencore-synth-translate.js';
import { gaia2Translator } from './roland-gaia2-translate.js';
import { JUPITER_X } from './zencore-scene-data.js';
import { SCREEN } from './zencore-synth-names.js';
import { PRESETS } from './zencore-presets.js';
import { GAIA2, MORE_MFX, MFX_DEFAULTS, REVERB_DELAY, GAIA2_PRESETS, WAVETABLES, MFX_LABELS } from './roland-gaia2-data.js';

const N = 'GAIA 2';
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const SETUP = at(0, 0x10);
const TEMP = at(1);
const USER_TONES = 512;
const NOT_TRIED = 'Never tried on a unit.';
const WRITE = 'press [SHIFT] + [MENU] (WRITE) on the GAIA 2';

const Z = zencore({
  model: [1, 5, 6], mfxTypes: 93, moreMfx: MORE_MFX, mfxDefaults: MFX_DEFAULTS, junoModes: 'I|II|I+II|JX I|JX II|III|I+III|II+III|I+II+III',
  typeLabels: { mfx: MFX_LABELS.split(';').map((t) => { const [n] = t.split(' '); return [Number(n), t.slice(n.length + 1)]; }) },
});
const REVERBS = REVERB_DELAY.map(([name, rows]) => ({ name, rows }));
const STEPS = 64;
const STEP_SIZE = 64;
const VOICES = 8;
const B = sceneBlocks(Z, { ...GAIA2, MDLSYN0: JUPITER_X.MDLSYN0, 'Sequencer Data': [STEPS * STEP_SIZE, []], 'Pad Data': [800, []] });
/** Blocks kept as bytes: [{ key, part, addr, size }] as a layout without settings. */
const rawLayout = (kind, list) => sceneBlocks(Z, Object.fromEntries(list.map((b) => [`${b.key}${b.size}`, [b.size, []]]))).layout(kind, list.map((b) => ({ ...b, struct: `${b.key}${b.size}` })));

// ------------------------------------------------------------------ tones: bank select and program
/** A1-1 to H8-8: group, bank and tone, eight each. */
const toneNumber = (i) => `${'ABCDEFGH'[i >> 6]}${((i >> 3) & 7) + 1}-${(i & 7) + 1}`;
const SH101_NAMES = [...PRESETS['SH-101'].split('|').slice(0, 96), 'INIT TONE'];
const BANKS = [
  { index: 0, name: 'USER', count: USER_TONES, msb: 85, lsb: 0 },
  { index: 1, name: 'PRESET', count: 256, msb: 85, lsb: 64, names: GAIA2_PRESETS.split('|'), model: 'tone' },
  { index: 2, name: 'SH-101', count: 97, msb: 97, lsb: 70, names: SH101_NAMES, model: 'analog' },
];
const [USER] = BANKS;
const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
function toneAt([msb, lsb, pc]) {
  const g = BANKS.find((x) => x.msb === msb && lsb >= x.lsb && (lsb - x.lsb) * 128 + pc < x.count);
  return g ? { group: g, i: (lsb - g.lsb) * 128 + pc } : null;
}

// ------------------------------------------------------------------ rows with the screen's names
/** Settings of a block under the screen's names. table: { document name: [label, section, card, extra] }. */
const named = (struct, prefix, table) => (off) => B.rowParams(struct, off, { prefix, section: '-', group: '-' }).map((p, i) => {
  const name = B.rowNames(struct)[i];
  const [label, section, group, extra] = table[name] ?? [];
  if (!label) throw new Error(`${struct}: no place for ${name}`);
  return { ...p, label, section, group, ...extra };
});
const bits = (d, o, n = 2) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[o + i] & 15); return v; };
const own = (p) => ({ ...p, dynamic: undefined });
/** Shown only while the setting `key` has one of the values. */
const when = (key, ...values) => ({ dynamic: (d) => ({ hidden: !values.includes(d[key]) }) });
const note = (v) => (v < 0 ? 'OFF' : `${noteName(v)} (${v})`);
const NOTES = range(129, (i) => [i - 1, note(i - 1)]);
const chordNote = { options: NOTES, format: undefined, default: -1 };
const BPM = { input: 'number', default: 12000, format: (v) => `${(v / 100).toFixed(2)} BPM` };
const category = { min: 0, max: 50, options: ALL_CATEGORIES.map((t, i) => [i, t]), format: undefined };

// Offsets of the switches that hide other settings, counted from the start of their own block; the block's start is added
// in tableOf() below.
const TABLES = WAVETABLES.split('|');
const waveList = TABLES.map((t, i) => [i + 1, `${num(i + 1, 2)} ${t}`]);
const NOISES = ['White-Pink', 'Pink-Applause', 'Stream-Bubble', 'VinlNz-EngineLp', 'MtlWind-DentNz'].map((t, i) => [i, t]);

const oscTable = (off) => {
  const wave = { 2: off + 28, 3: off + 41 };
  const xmod = (v) => when(off + 49, v);
  return {
    'OSC1 Range': ['Range', 'osc', 'OSC1'], 'OSC1 Pitch': ['Pitch', 'osc', 'OSC1'], 'OSC1 Level': ['OSC1', 'osc', 'Mixer'],
    'OSC1 Wavetable Number': ['Wavetable', 'osc', 'OSC1', { options: waveList, format: undefined, max: 16383, dynamic: (d) => { const v = bits(d, off + 14, 4); return v <= TABLES.length ? {} : { options: [...waveList, [v, String(v)]] }; } }],
    'OSC1 Wavetable Position': ['Position', 'osc', 'OSC1'], 'OSC1 P-Mod X': ['P-Mod X', 'osc', 'OSC1'], 'OSC1 P-Mod Y': ['P-Mod Y', 'osc', 'OSC1'], 'OSC1 P-Mod Limiter Sw': ['P-Mod Limiter Sw', 'osc', 'OSC1'],
    'OSC1 S-Mod Table Number': ['S-Mod Table', 'osc', 'OSC1', { options: range(15, (i) => [i, String(i)]), format: undefined, control: 'list' }], 'OSC1 S-Mod Shaping Depth': ['S-Mod Depth', 'osc', 'OSC1'], 'OSC1 S-Mod Drive': ['S-Mod Drive', 'osc', 'OSC1'],
    ...Object.assign({}, ...[2, 3].map((n) => ({
      [`OSC${n} Range`]: ['Range', 'osc', `OSC${n}`], [`OSC${n} Pitch`]: ['Pitch', 'osc', `OSC${n}`], [`OSC${n} Level`]: [`OSC${n}`, 'osc', 'Mixer'], [`OSC${n} Waveform`]: ['Waveform', 'osc', `OSC${n}`, { relayout: true }], [`OSC${n} Shape`]: ['Shape', 'osc', `OSC${n}`],
      [`OSC${n} Noise Variation`]: ['Noise Vari', 'osc', `OSC${n}`, { options: NOISES, format: undefined, control: 'list', ...when(wave[n], 5) }],
      ...Object.fromEntries([['Sine', 'Sine Shape', 0], ['Triangle', 'Triangle Shape', 1], ['Saw Down', 'Saw Shape', 2], ['Pulse', 'Pulse Shape', 3]].map(([k, label, v]) => [`OSC${n} ${k} Shape Select`, [label, 'osc', `OSC${n}`, when(wave[n], v)]])),
      [`OSC${n} Click Type`]: ['Click Type', 'osc', `OSC${n}`],
    }))),
    'Ring / Sync': ['Ring/Sync', 'osc', 'OSC modulation'], 'CrossMod Type': ['XMOD Type', 'osc', 'OSC modulation', { relayout: true }], 'CrossMod1 Depth': ['XMOD Depth', 'osc', 'OSC modulation', xmod(0)],
    'CrossMod2 Depth': ['XMOD2 Depth', 'osc', 'OSC modulation', xmod(1)], 'CrossMod2 Sens': ['XMOD2 Sens', 'osc', 'OSC modulation', xmod(1)], 'CrossMod2 Velocity Sens': ['XMOD2 Velocity Sens', 'osc', 'OSC modulation', xmod(1)],
  };
};
const lfoTable = (off) => Object.assign({}, ...[1, 2].map((l) => {
  const o = off + (l - 1) * 67;
  const [sec, card] = ['lfo', `LFO${l}`];
  const steps = when(o, 5);
  return {
    [`LFO${l} Waveform`]: ['Waveform', sec, card, { relayout: true }], [`LFO${l} Rate Sync`]: ['Rate Note Sync', sec, card, { relayout: true }],
    [`LFO${l} Rate`]: ['Rate', sec, card, when(o + 1, 0)], [`LFO${l} Rate Note`]: ['Rate Note', sec, card, when(o + 1, 1)],
    [`LFO${l} Key Trigger`]: ['Key Trigger', sec, card], [`LFO${l} Delay Time`]: ['Delay Time', sec, card], [`LFO${l} Fade Time`]: ['Fade Time', sec, card],
    [`LFO${l} Step Length`]: ['Step Length', sec, `LFO${l} steps`, { relayout: true, ...steps }],
    ...Object.fromEntries(range(4, (i) => [`LFO${l} Assign ${i + 1}`, [`Asgn ${i + 1}`, sec, `LFO${l} assign`]])), ...Object.fromEntries(range(4, (i) => [`LFO${l} Assign ${i + 1} Depth`, [`Depth ${i + 1}`, sec, `LFO${l} assign`]])),
    ...Object.fromEntries(range(16, (i) => [`LFO${l} Step ${i + 1}`, [`Step ${i + 1}`, sec, `LFO${l} steps`, { dynamic: (d) => ({ hidden: d[o] !== 5 || i > d[o + 6] }) }]])),
    ...Object.fromEntries(range(16, (i) => [`LFO${l} Step Curve ${i + 1}`, [`Step ${i + 1} Curve`, sec, `LFO${l} steps`, { dynamic: (d) => ({ hidden: d[o] !== 5 || i > d[o + 6] }) }]])),
  };
}));
const PTL = {
  'OSC Env Select': ['OSC Env Sel', 'osc', 'OSC envelope', { control: 'list' }], 'OSC Env Attack Time': ['Attack Time', 'osc', 'OSC envelope'], 'OSC Env Decay Time': ['Decay Time', 'osc', 'OSC envelope'],
  'Pitch Env Depth': ['Pitch Env Depth', 'osc', 'OSC envelope'], 'Pitch Env Velocity Sens': ['Pitch Env V-Sens', 'osc', 'OSC envelope'], 'OSC1 Pitch Env Enable': ['OSC1 Pitch Env Enable', 'osc', 'OSC envelope'],
  'OSC1 Position Env Depth': ['OSC1 WT Pos Env Depth', 'osc', 'OSC envelope'], 'OSC2 Shape Env Depth': ['OSC2 Shape Env Depth', 'osc', 'OSC envelope'], 'OSC3 Shape Env Depth': ['OSC3 Shape Env Depth', 'osc', 'OSC envelope'],
  'OSC1 P-Mod X Env Depth': ['OSC1 P-Mod X Env Depth', 'osc', 'OSC envelope'], 'OSC1 P-Mod Y Env Depth': ['OSC1 P-Mod Y Env Depth', 'osc', 'OSC envelope'], 'OSC1 S-Mod Depth Env Depth': ['OSC1 S-Mod Dpt Env Dpt', 'osc', 'OSC envelope'], 'OSC1 S-Mod Drive Env Depth': ['OSC1 S-Mod Drv Env Dpt', 'osc', 'OSC envelope'],
  'Filter Type': ['Type', 'filter', 'Filter'], 'Filter Slope': ['Slope', 'filter', 'Filter'], 'Cutoff Frequency': ['Cutoff Freq', 'filter', 'Filter'], Resonance: ['Resonance', 'filter', 'Filter'], 'Cutoff Keyfollow': ['Cutoff Key Follow', 'filter', 'Filter'],
  'VCF Drive': ['Drive', 'filter', 'Filter'], 'VCF Makeup Sense': ['Makeup Sens', 'filter', 'Filter'], 'TVF Cutoff Velocity Sens': ['Cutoff Velocity Sens', 'filter', 'Filter'], 'TVF Resonance Velocity Sens': ['Reso Velocity Sens', 'filter', 'Filter'],
  'Filter Env Depth': ['Depth', 'filter', 'Filter envelope'], 'TVF Env Velocity Sens': ['Velocity Sens', 'filter', 'Filter envelope'],
  ...Object.fromEntries(['Filter', 'Amp'].flatMap((e) => ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'].map((s) => [`${e} Env ${s}`, [s, 'filter', `${e} envelope`]]))),
  'Amp Level': ['Level', 'filter', 'Amp'], 'Amp Tone': ['Amp Tone', 'filter', 'Amp', { help: 'Reserved in Roland\'s document; the name is from the tone engine\'s own table' }], 'TVA Level Velocity Sens': ['Velocity Sens', 'filter', 'Amp'],
  'Portamento Time': ['Portamento Time', 'common', 'Common', { help: '0 is off' }], 'Unison Switch': ['Unison Switch', 'common', 'Common'], 'Unison Detune': ['Unison Detune', 'common', 'Common'], 'Unison Spread': ['Unison Spread', 'common', 'Common'],
  'Mono/Poly': ['Mono/Poly', 'common', 'Common'], 'Legato Switch': ['Legato Switch', 'common', 'Common', { help: 'With Mono/Poly at MONO' }], 'Bend Up Range': ['Bend Up Range', 'common', 'Control'], 'Bend Down Range': ['Bend Down Range', 'common', 'Control'],
  'Mod Mode': ['Mod Mode', 'common', 'Control', { control: 'list' }], 'Mod LFO Source': ['Mod LFO Source', 'common', 'Control'], 'Mod LFO Rate Sens': ['Mod LFO Rate Sens', 'common', 'Control'], 'Mod Sens': ['Mod Sens', 'common', 'Control'],
  ...Object.fromEntries([1, 2, 3].map((n) => [`Mod OSC${n} Pitch LFO Switch`, [`Mod OSC${n} Pitch LFO Sw`, 'common', 'Control']])),
};
const CONTROL = {
  'Tone Tempo': ['Tempo', 'common', 'Common', BPM], 'Pedal Function': ['Pedal Func', 'common', 'Control', { control: 'list' }], 'Pedal Polarity': ['Pedal Pole', 'common', 'Control'], 'Arpeggio Switch': ['Arp Sw', 'arp', 'Arpeggio'], 'Keyboard Hold Switch': ['Hold Switch', 'common', 'Common'],
  'Chord Memory Switch': ['Chord Switch', 'common', 'Chord memory'], ...Object.fromEntries(range(8, (i) => [`Chord Memory Note(${i + 1})`, [`Note ${i + 1}`, 'common', 'Chord memory', chordNote]])),
};
const SUB = {
  Level: ['Level', 'common', 'Common', { default: 127 }], Pan: ['Pan', 'common', 'Common', { default: 64 }], Tone: ['Tone', 'common', 'Common'], 'Effect Order': ['FX Order', 'fx', 'FX order'], 'Bend Mode': ['Bend Mode', 'common', 'Control'], 'Keyboard Velocity Mode': ['Key Velocity Mode', 'common', 'Control'],
  'Keyboard Fixed Velocity': ['Key Fixed Velocity', 'common', 'Control', { default: 100, help: 'With Key Velocity Mode at FIXED' }], 'LFO1 Assign Current Number': ['LFO1 Asgn on the panel', 'lfo', 'Panel'], 'LFO2 Assign Current Number': ['LFO2 Asgn on the panel', 'lfo', 'Panel'],
  'REVERB/DELAY LEVEL Knob Mode': ['REV/DLY Knob Mode', 'common', 'Control'],
};
const chorusTable = (off) => {
  const c = (label, extra) => [label, 'fx', 'Chorus', extra];
  return { Type: c('Type', { relayout: true }), 'A MODE': c('Mode A', when(off + 1, 1)), 'B MODE': c('Mode B', when(off + 1, 2)), 'C MODE': c('Mode C', when(off + 1, 3)), 'Noise Level': c('Noise Level'), 'Dry Level': c('Dry Level', { default: 127 }), 'Wet Level': c('Wet Level', { default: 64 }), 'Send Amount': c('Send Amount', { default: 127 }), Level: c('Level', { default: 127 }) };
};
const ARP = Object.fromEntries(Object.entries({ Duration: ['Duration', 80], 'Shuffle Rate': ['Shuffle Rate', 50], 'Octave Range': ['Oct Range'], Transpose: ['Transpose'], Mode: ['Mode'], 'Shuffle Resolution': ['Shuffle Reso'], Scale: ['Scale', 6], Velocity: ['Velocity'] }).map(([k, [l, v]]) => [k, [l, 'arp', 'Arpeggio', v === undefined ? {} : { default: v }]]));
const SEQ = {
  'Step Length': ['Step Length', 'seq', 'Sequencer', { default: 16, relayout: true }], Scale: ['Scale', 'seq', 'Sequencer', { default: 4 }], Direction: ['Mode', 'seq', 'Sequencer'], GateRatio: ['Gate Ratio', 'seq', 'Sequencer'], Shuffle: ['Shuffle', 'seq', 'Sequencer'], Smooth: ['Smooth', 'seq', 'Sequencer', { default: 1 }],
  'Motion Sw': ['Motion', 'seq', 'Sequencer'], 'Play Trans Sw': ['Play/Trans', 'seq', 'Sequencer'], ...Object.fromEntries(range(4, (i) => [`Mute Step Sw ${i + 1}`, [`Mute ${i + 1}`, 'seq', 'Sequencer', { internal: true, bias: 0, min: 0, max: 65535, default: 0, format: undefined }]])),
};
const assign = (axis) => [`${axis} assign`, 'pad', 'Motional pad', { input: 'number', help: 'The number of the moved setting. Roland\'s documents do not say which number is which setting: choose it on the GAIA 2.' }];
const PAD = {
  Speed: ['Speed', 'pad', 'Motional pad'], 'Motion X Assign': assign('X'), 'Motion Y Assign': assign('Y'), 'X Depth': ['X Depth', 'pad', 'Motional pad'], 'Y Depth': ['Y Depth', 'pad', 'Motional pad'], Loop: ['Loop', 'pad', 'Motional pad'], 'Key Trigger': ['Key Trig', 'pad', 'Motional pad'],
  Sync: ['Sync', 'pad', 'Motional pad'], 'Motion Sw': ['Motion', 'pad', 'Motional pad'], 'Snap Back': ['Snap Back', 'pad', 'Motional pad'],
};

// ------------------------------------------------------------------ sequencer: 64 steps of 64 bytes
// Control changes of the panel (Reference Manual, "Panel parameters assignment list"): what a motion moves
const CC_NAMES = {
  1: 'MOD', 3: 'CUTOFF', 5: 'PORTAMENTO', 9: 'RESONANCE', 12: 'MFX CTRL1', 13: 'MFX CTRL2', 14: 'MFX CTRL3', 15: 'ARP SW', 16: 'OSC1 LEVEL', 17: 'OSC2 LEVEL', 18: 'OSC3 LEVEL', 20: 'LFO1 SYNC', 21: 'LFO1 RATE NOTE', 22: 'PITCH ENV DEPTH', 23: 'PITCH ENV A', 24: 'PITCH ENV D', 25: 'SYNC/RING', 26: 'LFO1 DEPTH1', 28: 'LFO1 DEPTH2', 29: 'LFO1 RATE',
  30: 'LFO1 DEPTH3', 31: 'LFO1 DEPTH4', 35: 'LFO1 WAVE', 44: 'REV/DLY CTRL1', 45: 'REV/DLY CTRL2', 46: 'LFO2 SYNC', 47: 'LFO2 RATE NOTE', 48: 'P-MOD X', 49: 'P-MOD Y', 50: 'S-MOD DPT', 51: 'S-MOD DRV', 52: 'XMOD', 53: 'LFO2 DEPTH1', 55: 'LFO2 DEPTH2', 56: 'LFO2 RATE', 57: 'LFO2 DEPTH3', 58: 'LFO2 DEPTH4', 59: 'LFO2 WAVE',
  60: 'OSC1 RANGE', 61: 'OSC1 PITCH', 63: 'OSC1 POSITION', 69: 'TONE', 79: 'MFX ON/OFF', 81: 'FILTER ENV DEPTH', 82: 'KEY FOLLOW', 83: 'FILTER ENV A', 84: 'FILTER ENV D', 85: 'FILTER ENV S', 86: 'FILTER ENV R', 87: 'DRIVE', 89: 'AMP ENV A', 90: 'AMP ENV D', 91: 'REV/DLY SEND', 92: 'UNISON', 94: 'REV/DLY LEVEL', 96: 'AMP ENV S', 97: 'AMP ENV R',
  102: 'OSC2 RANGE', 103: 'OSC2 PITCH', 104: 'OSC2 WAVE', 105: 'OSC2 SHAPE', 108: 'FILTER TYPE', 109: 'FILTER SLOPE', 110: 'AMP LEVEL', 111: 'OSC3 RANGE', 112: 'OSC3 PITCH', 113: 'OSC3 WAVE', 114: 'OSC3 SHAPE', 119: 'MONO',
};
const CCS = range(129, (i) => [i - 1, i ? `CC${num(i - 1, 2)}${CC_NAMES[i - 1] ? ` ${CC_NAMES[i - 1]}` : ''}` : 'OFF']);
const GATES = range(102, (i) => [i, i === 101 ? 'TIE' : String(i)]);
const CHANCES = range(101, (i) => [i, i === 100 ? 'OFF' : String(i)]);
const SUBS = ['OFF', 'FLAM', '1/4', '1/3', '1/2'].map((t, i) => [i, t]);
function stepParams(off, seqOff) {
  const out = [];
  const past = (s) => ({ dynamic: (d) => ({ hidden: s > d[seqOff] }) });
  for (let v = 0; v < VOICES; v++) {
    for (let s = 0; s < STEPS; s++) {
      const o = off + s * STEP_SIZE;
      const p = (key, label, more) => out.push({ key: `v${v + 1}_s${s + 1}_${key}`, label: `Step ${s + 1} ${label}`, section: 'seq', group: `Voice ${v + 1}`, ...past(s), ...more });
      p('note', 'Note', { offset: o + 2 * v, nibbles: 2, bias: 128, min: -1, max: 127, default: -1, options: NOTES });
      p('velocity', 'Velocity', { offset: o + 16 + v, size: 1, min: 0, max: 127, default: 80 });
      p('gate', 'Gate', { offset: o + 24 + v, size: 1, min: 0, max: 101, default: 80, options: GATES });
      p('probability', 'Probability', { offset: o + 48 + v, size: 1, min: 0, max: 100, default: 100, options: CHANCES });
      p('sub', 'Sub Steps', { offset: o + 56 + v, size: 1, min: 0, max: 4, default: 0, options: SUBS });
    }
  }
  for (let m = 0; m < 4; m++) {
    for (let s = 0; s < STEPS; s++) {
      const o = off + s * STEP_SIZE;
      const p = (key, label, more) => out.push({ key: `m${m + 1}_s${s + 1}_${key}`, label: `Step ${s + 1} ${label}`, section: 'motion', group: `Motion ${m + 1}`, nibbles: 2, ...past(s), ...more });
      p('cc', 'Control', { offset: o + 32 + 2 * m, bias: 128, min: -1, max: 127, default: -1, options: CCS });
      p('value', 'Value', { offset: o + 40 + 2 * m, min: 0, max: 255, default: 0 });
    }
  }
  return out;
}
/** Muted steps: one bit each, the lowest bit is the first step (so in the preset tones: only this order keeps to their lengths). */
const muteParams = (seqOff) => range(STEPS, (s) => {
  const o = seqOff + 10 + 4 * (s >> 4);
  const [byte, bit] = [o + 3 - ((s & 15) >> 2), 1 << (s & 3)];
  return {
    key: `mute${s + 1}`, label: `Step ${s + 1} Mute`, section: 'seq', group: 'Muted steps', offset: byte, size: 1, min: 0, max: 1, default: 0, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', sendBytes: [o, 4],
    get: (d) => (d[byte] & bit ? 1 : 0), set: (d, v) => { d[byte] = v ? d[byte] | bit : d[byte] & ~bit; }, dynamic: (d) => ({ hidden: s > d[seqOff] }),
  };
});
/** The motional pad's recording: 200 positions of 16 bits, FFFF where there is none. */
const PAD_POINTS = 200;
const padPoints = (d, off) => range(PAD_POINTS, (i) => bits(d, off + 4 * i, 4)).filter((v) => v !== 32767).length;
const padParams = (off) => [{ key: 'pad_points', label: 'Recorded', section: 'pad', group: 'Motional pad', offset: off, size: 1, min: 0, max: PAD_POINTS, default: 0, readOnly: true, get: (d) => padPoints(d, off), set() {}, format: (v) => (v ? `${v} of ${PAD_POINTS} positions` : 'nothing'), help: 'Record a movement on the GAIA 2. The recording is kept, sent and saved with the tone.' }];

// ------------------------------------------------------------------ the tones
/** What both kinds of tone have: addresses from Temporary Tone Ext. */
const EXT_SIZES = { control: 25, sub: 10, fx: 288, chorus: 10, arp: 8 };
const SEQ_OFF = Object.values(EXT_SIZES).reduce((a, b) => a + b);
const EXT = [
  { struct: 'Tone Control', addr: 0, params: named('Tone Control', 'ctl_', CONTROL) },
  { struct: 'Tone Sub', addr: at(0, 0, 0x10), params: named('Tone Sub', 'sub_', SUB) },
  // no sends and control sources here: those 14 bytes are reserved
  { fx: 'plain', key: 'mfx', addr: at(0, 0, 0x20), prefix: 'mfx_', section: 'fx', group: 'MFX', labels: Z.options.typeLabels.mfx },
  { fx: 'plain', key: 'rev', types: REVERBS, addr: at(0, 0, 0x30), prefix: 'rev_', section: 'fx', group: 'Reverb / delay' },
  { struct: 'Tone Chorus', addr: at(0, 0, 0x40), params: (off) => named('Tone Chorus', 'cho_', chorusTable(off))(off) },
  { struct: 'Tone Arpeggio', addr: at(0, 0, 0x50), params: named('Tone Arpeggio', 'arp_', ARP) },
  { struct: 'Tone Sequencer', addr: at(0, 0, 0x60), params: (off) => [...named('Tone Sequencer', 'seq_', SEQ)(off), ...muteParams(off)] },
  { struct: 'Tone Motional Pad', addr: at(0, 0, 0x70), params: named('Tone Motional Pad', 'pad_', PAD) },
  { struct: 'Sequencer Data', addr: at(0, 1), params: (off) => stepParams(off, SEQ_OFF) },
  { struct: 'Pad Data', addr: at(0, 1, 0x40), params: padParams },
];
const toneCom = (off) => named('ToneCom', 'c_', { Category: ['Category', 'common', 'Common', category] })(off);
function toneLayout(kind, spec, first) {
  const L = B.layout(kind, spec);
  const { init } = L;
  const name = L.block('ToneCom').off;
  const pad = L.block('Pad Data');
  if (L.block('Tone Sequencer').off !== SEQ_OFF) throw new Error('GAIA 2: the sequencer block has moved');
  L.nameAt = name;
  L.init = () => {
    const d = init();
    for (let i = 0; i < pad.size; i++) d[pad.off + i] = i % 4 ? 15 : 7;
    setName(d.subarray(name, name + NAME_LENGTH), 'INIT TONE');
    writeParam(d, own(L.p('rev_switch')), 1); writeParam(d, own(L.p('mfx_switch')), 1);
    first?.(L, d);
    return d;
  };
  return L;
}
const MODEL = at(1, 0x40);
const TONE = toneLayout('tone', [
  ...EXT,
  { struct: 'GAIA2_LFO', addr: MODEL, params: (off) => named('GAIA2_LFO', '', lfoTable(off))(off) },
  { struct: 'GAIA2_OSC', addr: MODEL + at(0, 0, 2), params: (off) => named('GAIA2_OSC', '', oscTable(off))(off) },
  { struct: 'GAIA2_PTL', addr: MODEL + at(0, 0, 4), params: named('GAIA2_PTL', '', PTL) },
  { struct: 'ToneCom', addr: MODEL + at(0, 0, 8), params: toneCom },
]);
// The SH-101 comes with the unit; Roland sells the JUPITER-8 and the JUNO-106 for it, which use the same block
const ANALOG = syn0Rows([4, 1, 3]);
const ANALOG_TONE = toneLayout('analog', [
  ...EXT,
  { struct: 'MDLSYN0', addr: at(1, 0x10), params: (off) => ANALOG.rows(off, B) },
  { struct: 'ToneCom', addr: at(1, 0x10, 4), params: toneCom },
], ANALOG.init);

const SYS = {
  'Master Tune': ['MasterTune', 'general', 'General', SCREEN.masterTune], 'Master Key Shift': ['MasKeyShift', 'general', 'General'], 'System Tempo': ['Tempo', 'general', 'Tempo', BPM], 'Tempo Source': ['Tempo Src', 'general', 'Tempo'],
  'Metronome Switch': ['Metronome', 'general', 'Tempo'], 'Metronome Type': ['Metro Type', 'general', 'Tempo'], 'Metronome Count-In': ['Metro Count-In', 'general', 'Tempo', { control: 'list' }], 'Metronome Level': ['Metro Lev', 'general', 'Tempo', { default: 100 }], 'Line Output Gain': ['LineOut Gain', 'general', 'General'],
  'Startup Mode': ['Startup Mode', 'general', 'Startup'], 'Startup Tone': ['Startup Tone', 'general', 'Startup', { options: [...range(USER_TONES, (i) => [i, `USER ${toneNumber(i)}`]), ...BANKS[1].names.map((t, i) => [USER_TONES + i, `PRESET ${toneNumber(i)} ${t}`])], format: undefined, help: 'With Startup Mode at TONE. The order, USER before PRESET, is the one of the Reference Manual\'s list.' }],
  'Startup Last MSB': ['Last tone MSB', 'general', 'Startup', { readOnly: true }], 'Startup Last LSB': ['Last tone LSB', 'general', 'Startup', { readOnly: true }], 'Startup Last PC': ['Last tone PC', 'general', 'Startup', { readOnly: true }],
  'Screen Saver Time': ['Screen Saver Time', 'general', 'Display', { options: [[0, '1 min'], [1, '5 min'], [2, '10 min']] }], 'Screen Saver Type': ['Screen Saver Type', 'general', 'Display', { control: 'list', options: range(10, (i) => [i + 1, String(i + 1)]), format: undefined }],
  ...Object.fromEntries(['Param', 'View'].map((k) => [`${k} Pop-Up Time`, [`${k} Pop-Up Time`, 'general', 'Display', { format: (v) => (v ? `${(v / 10).toFixed(1)} s` : 'OFF') }]])), 'Display Style': ['Display Style', 'general', 'Display'],
  'Knob Mode': ['Knob Mode', 'control', 'Keyboard and knobs'], 'Motional Pad UI Sw': ['Motional Pad UI Sw', 'control', 'Keyboard and knobs'],
  'MIDI Channel': ['MIDI Ch', 'midi', 'MIDI', { control: 'list', options: range(16, (i) => [i + 1, String(i + 1)]), format: undefined }], 'MIDI Omni Mode': ['Omni Mode', 'midi', 'MIDI'], 'Remote Keyboard': ['Remote Kbd', 'midi', 'MIDI'], 'Local Switch': ['Local Sw', 'midi', 'MIDI', { default: 1 }], 'CC Map Select': ['CC Map', 'midi', 'MIDI'],
  'Sync Mode': ['Sync Mode', 'midi', 'Sync'], 'Sync Out': ['Sync Out', 'midi', 'Sync', { control: 'list' }], 'Arpeggio Sync Start': ['Arp Sync', 'midi', 'Sync'],
  ...Object.fromEntries([['Receive Program Change', 'Rx PC'], ['Receive Bank Select', 'Rx Bank'], ['Receive Pitch Bend', 'Rx Bend'], ['Receive Poly Key Pressure', 'Rx Poly Pres'], ['Receive Channel Pressure', 'Rx Ch Pres'], ['Receive Modulation', 'Rx Mod'], ['Receive Volume', 'Rx Volume'], ['Receive Pan', 'Rx Pan'], ['Receive Expression', 'Rx Exp'], ['Receive Hold-1', 'Rx Hold-1'], ['Rx StartStop', 'Rx StartStop']].map(([k, l]) => [k, [l, 'midi', 'MIDI Rx', { default: 1 }]])),
  'USB Audio Input Level': ['USB In Lev', 'midi', 'USB', { default: 127 }], 'USB Audio Output Level': ['USB Out Lev', 'midi', 'USB', { default: 127 }], 'USB Audio USB IN Thru': ['USB Audio Thru', 'midi', 'USB', { default: 1 }],
};
const SYS_CONTROL = {
  'Transmit Program Change': ['Tx PC', 'midi', 'MIDI Tx', { default: 1 }], 'Transmit Bank Select': ['Tx Bank', 'midi', 'MIDI Tx', { default: 1 }], 'Keyboard Velocity': ['Velocity', 'control', 'Keyboard and knobs'], 'Keyboard Velocity Curve': ['Velo Crv', 'control', 'Keyboard and knobs', { default: 1 }], 'Keyboard Velocity Curve Offset': ['Velo Offset', 'control', 'Keyboard and knobs'],
  'Pedal Source': ['PedalSource', 'control', 'Pedal'], 'Pedal Function': ['Pedal Function', 'control', 'Pedal', { control: 'list' }], 'Pedal Polarity': ['Pedal Pole', 'control', 'Pedal'],
};
const EQ_LABELS = { ...SCREEN.eq, 'EQ Switch': 'Switch' };
const SYSTEM = B.layout('system', [
  { struct: 'System Common', addr: 0, params: named('System Common', 'sys_', SYS) },
  { struct: 'System Control', addr: at(0, 0, 1), params: named('System Control', 'ctl_', SYS_CONTROL) },
  { struct: 'Master EQ', addr: at(0, 0, 2), prefix: 'meq_', section: 'master', group: 'Master EQ', labels: EQ_LABELS },
  { struct: 'Master Comp', addr: at(0, 0, 3), prefix: 'mcomp_', section: 'master', group: (l) => (l === 'Switch' || /^Split/.test(l) ? 'Master Comp' : `Master Comp ${l.split(' ')[0].toLowerCase()}`), labels: { 'Split Freq Low': 'Split Low', 'Split Freq Hi': 'Split High' } },
]);

// ------------------------------------------------------------------ addresses
// A user tone: its settings (40 xx) can be told apart, its model comes as 2,048 bytes whose order Roland does not print
const RAW = at(0x10);
const USER_TONE = rawLayout('usertone', [...TONE.blocks.slice(0, EXT.length).map(({ key, addr, size }) => ({ key, addr, size })), ...range(16, (i) => ({ key: 'model', part: i, addr: RAW + at(0, 0, 2 * i), size: 256 }))]);
const raw0 = USER_TONE.block('model', 0);
/** The name in the first bytes of a user tone's model, as in the preset file; '' when they are not text. */
const rawName = (d) => { const b = range(NAME_LENGTH, (i) => bits(d, 2 * i)); return b.every((x) => x >= 0x20 && x < 0x7f) ? String.fromCharCode(...b).trimEnd() : ''; };
const demoUser = (i) => {
  const d = USER_TONE.init();
  const t = TONE.init();
  d.set(t.subarray(0, raw0.off));
  `User ${toneNumber(i)}`.padEnd(NAME_LENGTH).split('').forEach((c, k) => { d[raw0.off + 2 * k] = c.charCodeAt(0) >> 4; d[raw0.off + 2 * k + 1] = c.charCodeAt(0) & 15; });
  return d;
};
const A = zencoreAreas(Z, {
  name: N, definition: () => def,
  areas: [
    { key: 'system', label: 'System', base: 0, L: SYSTEM, object: 'system', seconds: 1, regions: [0] },
    { key: 'tone', label: 'Tone being played', base: TEMP, L: TONE, object: 'tone', dump: false, regions: [0, MODEL] },
    { key: 'analog', label: 'SH-101 tone being played', base: TEMP, L: ANALOG_TONE, object: 'analog', dump: false, regions: [0, at(1, 0x10)] },
    { key: 'users', label: (i) => `User tone ${toneNumber(i)}`, base: at(0x40), step: at(0, 2), count: USER_TONES, L: USER_TONE, object: null, entry: 'User tones', seconds: 4, regions: [0, RAW], init: demoUser, name: (d) => rawName(d.subarray(raw0.off)) },
  ],
});

// ------------------------------------------------------------------ the tone pages
const T = gaia2Translator({ L: TONE, id: 'roland-gaia-2', mfxTypes: Z.mfxTypes, tables: TABLES, targets: TONE.p('lfo1_assign_1').options.map(([, t]) => t) });
const TA = modelTranslator({ L: ANALOG_TONE, struct: 'MDLSYN0', id: 'roland-gaia-2', mfxTypes: Z.mfxTypes, models: [1, 3, 4] });
const adsr = (e) => ({ envelope: { keys: { attack: `${e}_env_attack_time`, decay: `${e}_env_decay_time`, sustain: `${e}_env_sustain_level`, release: `${e}_env_release_time` } } });
const lfoSteps = (l) => ({ note: `The wave of LFO${l} drawn by hand, used with Waveform at STEP: -72 to +72. The Asgn and Depth settings say what it moves. Curve is the shape of each step, 0 to 36 as in Roland's list.`, steps: { lanes: { '': 'Step', Curve: 'Curve' }, end: `lfo${l}_step_length` } });
const VOICE_CARDS = range(VOICES, (i) => `Voice ${i + 1}`);
const MOTION_CARDS = range(4, (i) => `Motion ${i + 1}`);
const LFO_CARDS = [1, 2].flatMap((l) => [{ group: `LFO${l}` }, { group: `LFO${l} assign`, rows: range(4, (i) => ({ label: `Assign ${i + 1}`, keys: [`lfo${l}_assign_${i + 1}`, `lfo${l}_assign_${i + 1}_depth`] })) }]);
const EXT_LAYOUT = [{ group: 'Common' }, { group: 'Control' }, { group: 'Chord memory' }, { group: 'MFX', wide: true }, { group: 'Chorus' }, { group: 'Reverb / delay', wide: true }, { group: 'FX order' }, { group: 'Arpeggio' }, { group: 'Sequencer', wide: true }, { group: 'Muted steps', wide: true }, ...[...VOICE_CARDS, ...MOTION_CARDS].map((group) => ({ group, wide: true })), { group: 'Motional pad' }];
const EXT_INFO = {
  'Chord memory': { note: 'The notes that one key plays with Chord Switch ON.' },
  'Muted steps': { note: 'ON silences the step in all 8 voices.', steps: { end: 'seq_step_length', lanes: { Mute: 'Mute' } } },
  ...Object.fromEntries(VOICE_CARDS.map((g) => [g, { note: 'One of the 8 notes of each step. Gate is in percent of the step, TIE holds the note into the next one. Probability is the chance that the step plays, Sub Steps repeats it.', steps: { end: 'seq_step_length', lanes: { Note: 'Note', Velocity: 'Velocity', Gate: 'Gate', Probability: 'Probability', 'Sub Steps': 'Sub Steps' }, zero: { Note: -1 }, height: 44 } }])),
  ...Object.fromEntries(MOTION_CARDS.map((g) => [g, { note: 'A setting that the steps move, with its value 0 to 255. Motion on the Sequencer page plays it. The controls have the numbers of CC Map PANEL CC.', steps: { end: 'seq_step_length', lanes: { Control: 'Control', Value: 'Value' }, zero: { Control: -1 } } }])),
};
const EXT_SECTIONS = [{ key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' }, { key: 'seq', label: 'Sequencer' }, { key: 'motion', label: 'Motion' }, { key: 'pad', label: 'Motional pad' }];

const other = { tone: 'analog', analog: 'tone' };
const pageName = { tone: 'Tone', analog: 'SH-101' };
const readTone = (api, L) => A.read(api, L, TEMP);
const recall = (ctx, g, i) => A.setBytes(ctx.deviceId, SETUP, toneBytes(g, i));
/** A user tone's name: the first of the 16 data blocks, asked for whole as the document wants it. */
const userName = async (api, i) => rawName(await A.readBytes(api, A.address('users', i) + RAW, 256));
function tonePage({ key, L, groups, sections, layout, groupInfo, label, icon, translator, note }) {
  const nm = (d) => nameOf(d.subarray(L.nameAt, L.nameAt + NAME_LENGTH));
  const set = (d, s) => { setName(d.subarray(L.nameAt, L.nameAt + NAME_LENGTH), s); return d; };
  const cat = own(L.p('c_category'));
  const live = A.live(L, () => TEMP);
  return {
    ...live, key, page: pageName[key], label, icon, cols: 3, init: L.init, namesFrom: ['tone'],
    fetch: async (api) => {
      const now = toneAt(await A.readBytes(api, SETUP, 3));
      if (now?.group.model === other[key]) throw new Error(`The ${N} plays "${now.group.names[now.i]}" of ${now.group.name}: open the page ${pageName[other[key]]}.`);
      return readTone(api, L);
    },
    sections, layout, groupInfo,
    name: nm, setName: set, nameField: { length: NAME_LENGTH, help: 'Printable ASCII', get: nm, set, send: (d, ctx) => [Z.nameMessage(ctx.deviceId, TEMP + L.block('ToneCom').addr, d.subarray(L.nameAt, L.nameAt + NAME_LENGTH))] },
    category: (d) => CATEGORY_IDS[readParam(d, cat)] ?? 'none', setCategory: (d, id) => { const n = CATEGORY_IDS.indexOf(id); if (n > 0) writeParam(d, cat, n); return d; },
    sendAll: { label: `Send to ${N}`, title: 'Write the whole tone into the one being played', memory: false, build: (d, ctx) => A.write(ctx.deviceId, L, TEMP, d) },
    fromSyx: A.fromSyx(L, [key]),
    toCommon: (d) => translator.toCommon(d), fromCommon: (c, b) => translator.fromCommon(c, b),
    note: `${NOT_TRIED} ${note} To keep a tone, ${WRITE}: Roland does not document storing over MIDI.`,
    slots: {
      label: 'Tones', banks: groups.map((g) => [g.index, g.name]), count: (b) => BANKS[b].count, slotLabel: (b, i) => toneNumber(i), needs: 'sysex', name: nm,
      names: (b) => BANKS[b].names ?? null, autoNames: [], writable: () => false,
      recall: (b, i, ctx) => recall(ctx, BANKS[b], i),
      fetchName: async (api, b, i) => BANKS[b].names?.[i] ?? userName(api, i),
      fetch: async (api, b, i) => {
        const want = BANKS[b].names?.[i] ?? await userName(api, i).catch((err) => { if (err.cancelled) throw err; return ''; });
        await api.g.client.send(Uint8Array.from(recall(api.ctx, BANKS[b], i)));
        for (let t = 0; ; t++) {
          await sleep(api.g.demo ? 0 : 250);
          const d = await readTone(api, L);
          if (!want || nm(d) === want || t > 7) { if (want && nm(d) !== want) api.toast?.(`The ${N} answers with "${nm(d)}", not "${want}". Is it a tone of the other model?`, 'warn'); return d; }
        }
      },
      note: (b) => (BANKS[b] === USER ? 'Play selects the tone, Edit also reads it. A user tone can be of either model; complete dumps hold both.' : 'Play selects the tone, Edit also reads it.'),
    },
  };
}
const toneObject = {
  ...tonePage({
    key: 'tone', L: TONE, groups: [BANKS[0], BANKS[1]], label: 'GAIA 2 tone', icon: '◆', translator: T, note: 'This is the tone being played, heard at once.',
    sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'lfo', label: 'LFO' }, { key: 'filter', label: 'Filter / amp' }, { key: 'common', label: 'Common' }, ...EXT_SECTIONS],
    layout: [{ group: 'OSC1' }, { group: 'OSC2' }, { group: 'OSC3' }, { group: 'Mixer' }, { group: 'OSC modulation' }, { group: 'OSC envelope', wide: true }, ...LFO_CARDS, { group: 'Panel' }, { group: 'LFO1 steps', wide: true }, { group: 'LFO2 steps', wide: true }, { group: 'Filter' }, { group: 'Filter envelope' }, { group: 'Amp' }, { group: 'Amp envelope' }, ...EXT_LAYOUT],
    groupInfo: { ...EXT_INFO, 'Filter envelope': adsr('filter'), 'Amp envelope': adsr('amp'), 'OSC envelope': { note: 'OSC Env Sel chooses which depth the ENV DEPTH knob sets; all of them work together.', envelope: false }, Panel: { note: 'The Asgn that the LFO knobs of the panel show.' }, 'LFO1 steps': lfoSteps(1), 'LFO2 steps': lfoSteps(2) },
  }),
  autoLoad: true,
};
const analogObject = { ...tonePage({
  key: 'analog', L: ANALOG_TONE, groups: [BANKS[0], BANKS[2]], label: 'SH-101 tone', icon: '◇', translator: TA, note: 'This is the tone being played, heard at once. The JUPITER-8 and JUNO-106 that Roland sells for the GAIA 2 use the same settings and open here too (assumed).',
  sections: [...ANALOG.sections, ...EXT_SECTIONS],
  layout: [...ANALOG.layout.filter((l) => !['MFX', 'MFX control'].includes(l.group)), ...EXT_LAYOUT, { group: 'Panel' }],
  groupInfo: { ...ANALOG.groupInfo, ...EXT_INFO, Panel: { note: 'Kept with the tone; the SH-101 has one LFO.' } },
}), fetchOnOpen: false }; // opened while a ZEN-Core tone plays, a read would only fail
for (const p of ANALOG_TONE.params) if (p.section === 'lfo') p.section = 'common';

const systemObject = {
  ...A.live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init,
  sections: [{ key: 'general', label: 'General' }, { key: 'control', label: 'Control' }, { key: 'midi', label: 'MIDI / USB' }, { key: 'master', label: 'Master effects' }],
  note: `${NOT_TRIED} Whether the ${N} keeps changes made over MIDI after power-off is not documented. Device ID, Tx Edit, Rx Exclusive and Soft Thru can only be set on the unit.`,
};

// ------------------------------------------------------------------ simulator
const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x65, 0x03, 0x00, 0x00, 0x00, 0x03, 0x00, 0x01, 0xf7]; // as printed, software revision included
/** The unit's memory as the address map prints it. Presets are first values with their names. */
function simulate() {
  const S = A.simulator(IDENTITY, { extra: [[SETUP, toneBytes(BANKS[1], 0)]], after: (a) => { if (a === SETUP) load(); } });
  function load() {
    const x = toneAt(S.state.mem.get(SETUP));
    if (!x) return;
    const L = x.group.model === 'analog' ? ANALOG_TONE : TONE;
    const d = L.init();
    let name = x.group.names?.[x.i];
    if (!name) { const u = A.address('users', x.i); S.ensure(u); d.set(S.block({ blocks: USER_TONE.blocks.slice(0, EXT.length) }, u)); name = rawName(S.state.mem.get(u + RAW)); }
    setName(d.subarray(L.nameAt, L.nameAt + NAME_LENGTH), name);
    S.put(L, TEMP, d);
  }
  S.ensure(0);
  load();
  return { state: S.state, handle: S.handle };
}

export const def = {
  identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: '[MENU], SYSTEM, SYSTEM MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: '[MENU], SYSTEM, SYSTEM MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit', value: 'ON', where: '[MENU], SYSTEM, SYSTEM MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the tones of the GAIA 2 and its SH-101 model with effects, arpeggio, sequencer and motional pad, and the system settings; dumps all user tones. Built from Roland\'s documents and update 1.12: the OS is encrypted. Not checked on hardware.',
  sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20,
  speedTest: { only: true, read: { dump: 'tone' } }, // requests only
  ...A.messages, simulate,
  objects: [toneObject, analogObject, systemObject],
};
export const _test = { Z, A, B, TONE, ANALOG_TONE, SYSTEM, USER_TONE, BANKS, toneAt, toneBytes, toneNumber, rawName, SETUP, TEMP, RAW, IDENTITY, TABLES, STEPS };
export default def;
