// Roland TD-17 (V-Drums sound module, 2018; TD-17-L too): kits, triggers and setup over SysEx. Built from Roland's MIDI Implementation 2.00 (2022) and the Data List of program 2.00; the program that runs
// the unit is encrypted: nothing here was checked against it, nor on a unit. docs/devices/roland-td17.md. The pages come from roland-td-vkit.js and roland-td-vdef.js.
import * as data from './roland-td17-data.js';
import { at, upTo, num, vkit } from './roland-td-vkit.js';
import { vdef } from './roland-td-vdef.js';
import { linear } from './roland-td-vtranslate.js';

const { GROUPS } = data, PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE', 'AUX'];
const HEADS = ['KICK', ...['SNARE', 'TOM1', 'TOM2', 'TOM3'].flatMap((p) => [`${p} HEAD`, `${p} RIM`]), ...['HI-HAT', 'CRASH1', 'CRASH2', 'RIDE'].flatMap((p) => [`${p} BOW`, `${p} EDGE`]), 'RIDE BELL', 'AUX HEAD', 'AUX RIM'];
/** The groups of the Data List whose instruments have V-Edit settings of their own. */
const PAGE = { KICK: 'KICK', SNARE: 'SNARE', 'CROSS STICK': 'CROSS STICK', TOM: 'TOM', 'HI-HAT': 'HI-HAT', RIDE: 'RIDE, CRASH, SPLASH/CHINA', CRASH: 'RIDE, CRASH, SPLASH/CHINA', 'SPLASH/CHINA': 'RIDE, CRASH, SPLASH/CHINA' };
const groupFirst = (n) => GROUPS.find((g) => g[0] === n)[1], groupAt = (v) => GROUPS.find(([, a, n]) => v >= a && v < a + n)?.[0];
const layer = (vedit, prefix, section, word) => ({ vedit, prefix, section, card: (c) => (word ? { Instrument: 'Sub instrument', 'V-Edit': 'Sub V-Edit' }[c] : c) });
const sounds = (struct, a, key) => HEADS.map((_, i) => [struct, a + at(i), key, i]);
const split = (K) => ({ dynamic: (d) => ({ hidden: P.get(d, K.at('comp') + 2, 4) === 0 }) });

const P = vkit({
  name: 'TD-17', data, insts: data.INSTS, groups: GROUPS, user: 100, heads: HEADS, pads: PADS,
  page: (v, { USER, KNOWN }) => (v === 0 ? null : v >= USER ? 'Other than the above' : v < KNOWN ? PAGE[groupAt(v)] ?? 'Other than the above' : null),
  kit: {
    layout: [['KitCommon', 0, 'common'], ['KitMidi', at(1), 'midi'], ['KitAmbience', at(3), 'room'], ['KitReverb', at(4), 'reverb'], ['KitMasterComp', at(5), 'comp'], ['KitMfx', at(16), 'mfx'],
      ...sounds('KitUnitCommon', at(32), 'sound'), ...sounds('KitUnitInst', at(64), 'main'), ...sounds('KitUnitInst', at(96), 'sub'), ...sounds('KitUnitVEdit', at(128), 'vmain'), ...sounds('KitUnitVEdit', at(128 + 32), 'vsub')],
    name: 12, subName: 16, sub: true,
    layers: { main: layer('vmain', 'pad.', 'pad', false), sub: layer('vsub', 'sub.', 'sub', true) },
    sound: {
      Pan: ['pan', 'Pan', 'Mix', 'pad'], 'Ambience Send Level': ['room', 'Ambience send', 'Mix', 'pad'], RevSendLevel: ['reverb', 'Reverb send', 'Mix', 'pad'], 'Multi FX Send Level': ['fx', 'MFX send', 'Mix', 'pad'],
      'Eq Switch': ['eq', 'Switch', 'Equalizer', 'pad'], 'Eq Low Freq': ['eq.lf', 'Low freq', 'Equalizer', 'pad'], 'Eq Low Gain': ['eq.lg', 'Low gain', 'Equalizer', 'pad'], 'Eq Mid Freq': ['eq.mf', 'Mid freq', 'Equalizer', 'pad'], 'Eq Mid Q': ['eq.mq', 'Mid Q', 'Equalizer', 'pad'], 'Eq Mid Gain': ['eq.mg', 'Mid gain', 'Equalizer', 'pad'], 'Eq High Freq': ['eq.hf', 'High freq', 'Equalizer', 'pad'], 'Eq High Gain': ['eq.hg', 'High gain', 'Equalizer', 'pad'],
      'Sub Inst Switch': ['subsw', 'Sub instrument', 'Layer', 'sub'], 'Layer Type': ['layer', 'Layer type', 'Layer', 'sub', '', { relayout: true }],
      'Fade Point': ['fade', 'Fade point', 'Layer', 'sub', 'The strike force from which the sub instrument sounds', { dynamic: (d) => ({ hidden: d[P.KIT.at('sound', P.view.head) + 3] === 0 }) }], // not for MIX
    },
    cells: ['Pan', 'Ambience Send Level', 'RevSendLevel', 'Multi FX Send Level'],
    common: {
      'Kit Volume': ['volume', 'Kit volume', 'Kit', 'kit'], 'Xstick Switch': ['xstick', 'Cross stick', 'Snare', 'kit', 'The snare pad makes the cross stick sound'], 'Xstick Volume': ['xstick.level', 'Cross stick volume', 'Snare', 'kit'],
      'Pedal HH Volume': ['pedal', 'Pedal volume', 'Hi-hat', 'kit'], 'HH Open/Close Balance': ['hhbal', 'Open/close balance', 'Hi-hat', 'kit', 'Below 0: the open hi-hat is softer than the closed one'],
    },
    blocks: [
      ['room', 'room', 'Ambience', 'room.', {}], ['reverb', 'room', 'Reverb', 'reverb.', { 'LF Damp': 'LF damp', 'HF Damp': 'HF damp' }],
      ['comp', 'master', 'Kit compressor', 'comp.', { Balance: 'Mix balance' }, (K) => ({
        Type: { relayout: true, ask: () => [K.at('comp')], help: 'The TD-17 may set other values with it: they are read again' }, 'Split Freq': { relayout: true, help: 'SINGLE: one band, set by the Hi values' },
        ...Object.fromEntries(['Gain', 'Threshold', 'Ratio', 'Knee', 'Attack', 'Release'].map((n) => [`Lo ${n}`, split(K)])),
      })],
    ],
    first: [1, 36, 37, 82, 82, 86, 86, 90, 90, 138, 139, 175, 176, 177, 178, 157, 158, 159, 223, 224],
    notes: [36, 38, 40, 48, 50, 45, 47, 43, 58, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28], moreNotes: { 'Note SNARE (XSTICK)': 37, 'Note HI-HAT CLOSE (BOW)': 42, 'Note HI-HAT CLOSE (EDGE)': 22, 'Note HI-HAT PEDAL': 44 },
  },
  trigger: {
    inputs: PADS, type: 'Pad Type', usual: { KICK: 'KD10', SNARE: 'PDX12', TOM1: 'PDX8', TOM2: 'PDX8', TOM3: 'PDX8', 'HI-HAT': 'VH10', CRASH1: 'CY12C', CRASH2: 'CY12C', RIDE: 'CY13R', AUX: 'BT1' },
    rows: {
      'Pad Type': ['type', 'Pad type', 'Input', 'The TD-17 sets the other values to suit it: they are read again. Units before program 1.02 have another list'], Sensitivity: ['sens', 'Sensitivity', 'Basic'], Threshold: ['threshold', 'Threshold', 'Basic', 'Hits softer than this make no sound'], Curve: ['curve', 'Curve', 'Basic', 'How the strike force becomes loudness'],
      RimGain: ['rim', 'Rim gain', 'Basic', 'Loudness of the rim or edge against the strike force'], 'Head/Rim Adj': ['headrim', 'Head/rim adjust', 'Basic', 'Raise it when a hard hit on the head sounds the rim'],
      'Scan Time': ['scan', 'Scan time', 'Advanced'], 'Mask Time': ['mask', 'Mask time', 'Advanced', 'Raise it when one hit of the kick sounds twice'], 'Retrig Cancel': ['retrig', 'Retrigger cancel', 'Advanced'], ExtNoiseCancel: ['noise', 'External noise cancel', 'Advanced', 'Keeps sounds from outside from setting off the pad'],
    },
    misc: { 'Pedal HH Sens': ['Pedal sensitivity', 'Hi-hat', 'How easily the pedal makes a foot splash'], 'XStick Adj': ['Cross stick adjust', 'Snare', 'Higher: a rim shot sounds the cross stick more easily'] },
  },
  setup: { layout: [['Click', at(2), 'click'], ['SetupMisc', at(3), 'usb']], blocks: [['click', 'Click', 'click.', {}], ['usb', 'USB audio', '', { 'USB Input Gain': 'Input gain', 'USB Output Gain': 'Output gain' }]] },
});

const BY_NOTE = [[[35, 36], 'KICK'], [[37], 'CROSS STICK'], [[38, 40], 'SNARE'], [[41, 43, 45, 47, 48, 50], 'TOM'], [[42, 44, 46], 'HI-HAT'], [[49, 57], 'CRASH'], [[52, 55], 'SPLASH/CHINA'], [[51, 53, 59], 'RIDE']];
const { def, test } = vdef({
  P, model: [0, 0, 0, 0x4b], kits: 100, seconds: 5, identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x4b, 0x03, 0, 0, 0, 0, 0, 0x02, 0xf7], // as printed for program 2.00
  sections: [['pads', 'Pads'], ['pad', 'Pad'], ['sub', 'Sub instrument'], ['kit', 'Kit'], ['room', 'Ambience'], ['fx', 'Effects'], ['master', 'Master'], ['midi', 'MIDI']],
  cards: ['Pad', 'Instrument', 'V-Edit', 'Mix', 'Equalizer', 'Layer', 'Sub instrument', 'Sub V-Edit', 'Kit', 'Snare', 'Hi-hat', 'Ambience', 'Reverb', 'Multi-effect', 'Multi-effect steps', 'Kit compressor'],
  groupInfo: { Reverb: { envelope: false }, 'Kit compressor': { envelope: false }, Layer: { note: 'A second instrument for the same pad.' } },
  columns: [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['room', 'Ambience'], ['reverb', 'Reverb'], ['fx', 'MFX send']], kitNote: 'V-Edit, equalizer and the sub instrument are on the next two tabs.',
  triggerCards: ['Snare', 'Hi-hat'], setupCards: ['Click', 'USB audio'], setupNote: 'MIDI, outputs and the rest can only be set on the unit.',
  midi: { where: '[SETUP], MIDI, SYS EX tab', receive: 'Receive Exclusive', transmit: 'Transmit Edit Data', notes: 'MIDI Tx/Rx Sw', notesWhere: '[SETUP], MIDI, BASIC tab' },
  translate: {
    family: 'roland-td-17', room: 'RevSendLevel', firstFor: (note) => groupFirst(BY_NOTE.find(([n]) => n.includes(note))?.[1] ?? 'PERCUSSION'), spare: [18, 19], also: { 35: 0, 42: 9, 44: 9 },
    effects: (d, { KIT, get }) => { const o = KIT.at('reverb'); return d[o] ? { reverb: { type: ['Room', 'Room', 'Hall', 'Hall', 'Plate'][d[o + 1]] ?? 'Room', level: Math.min(1, linear(get(d, o + 10, 4, true))) } } : {}; },
  },
  coverage: 'Edits the 100 kits (20 sounds with sub instruments, V-Edit, equalizers, ambience, reverb, compressor, 41 multi-effects), the triggers and the setup in the memory of the TD-17. Built from Roland\'s documents: the OS is encrypted. Not checked on hardware.',
  midiNotes: ['Each pad sends and is played by the note set in the kit. The hi-hat has notes for open, closed and pedal.', 'Program changes select the kits.'],
});
export { def };
export const _test = { ...test, PAGE, groupAt, upTo, num };
export default def;
