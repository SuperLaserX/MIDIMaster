// Roland TD-07 (V-Drums sound module, 2020): kits, triggers and setup over SysEx. Built from Roland's MIDI Implementation 1.00 (2020) and the Data List; the program that runs the unit is encrypted:
// nothing here was checked against it, nor on a unit. docs/devices/roland-td07.md. The pages come from roland-td-vkit.js and roland-td-vdef.js.
import * as data from './roland-td07-data.js';
import { at, vkit } from './roland-td-vkit.js';
import { vdef } from './roland-td-vdef.js';
import { linear } from './roland-td-vtranslate.js';

const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE'];
const HEADS = ['KICK', 'SNARE HEAD', 'SNARE RIM', 'TOM1 HEAD', 'TOM2 HEAD', 'TOM3 HEAD', ...['HI-HAT', 'CRASH1', 'CRASH2', 'RIDE'].flatMap((p) => [`${p} BOW`, `${p} EDGE`]), 'RIDE BELL'];
/** Roland's documents do not say which V-Edit settings an instrument has: read off its name, as the TD-17's Data List sorts such names. [from, to, page] */
const PAGES = [[1, 11, 'KICK'], [20, 31, 'SNARE, TOM'], [44, 59, 'SNARE, TOM'], [71, 78, 'HI-HAT'], [82, 105, 'RIDE, CRASH, RIDE, CHINA, SPLASH']];
const sounds = (struct, a, key) => HEADS.map((_, i) => [struct, a + at(i), key, i]);
const FIRST_FOR = [[[35, 36], 1], [[37, 38, 40], 20], [[41, 43], 47], [[45, 47], 46], [[48, 50], 44], [[42, 44, 46], 71], [[49, 57], 94], [[52], 102], [[55], 104], [[51, 59], 82], [[53], 84]];

const P = vkit({
  name: 'TD-07', data, insts: data.INSTS, heads: HEADS, pads: PADS,
  page: (v, { KNOWN }) => (v === 0 || v >= KNOWN ? null : PAGES.find(([a, b]) => v >= a && v <= b)?.[2] ?? 'OTHERS'),
  guess: 'Roland does not say which settings an instrument has. Choose the ones that the display of the TD-07 shows',
  kit: {
    layout: [['KitCommon', 0, 'common'], ['KitMidi', at(1), 'midi'], ['KitMfx', at(16), 'mfx'], ...sounds('KitUnitCommon', at(32), 'sound'), ...sounds('KitUnitLayer', at(64), 'main'), ...sounds('KitUnitVEdit', at(96), 'vmain'), ['KitMCRRoom', at(128 + 16), 'room'], ['KitMCROverhead', at(128 + 32), 'overhead']],
    name: 12, sub: false,
    layers: { main: { vedit: 'vmain', prefix: 'pad.', section: 'pad', card: (c) => c, extra: { 'Transient Switch': ['trans', 'Switch', 'Transient'], 'Transient Time': ['trans.time', 'Time', 'Transient'], 'Transient Attack': ['trans.attack', 'Attack', 'Transient'], 'Transient Release': ['trans.release', 'Release', 'Transient'], 'Transient Gain': ['trans.gain', 'Gain', 'Transient'] } } },
    sound: {
      Pan: ['pan', 'Pan', 'Mix', 'pad'], 'Room Send Level': ['room', 'Room send', 'Mix', 'pad'], 'Overhead Send Level': ['overhead', 'Overhead send', 'Mix', 'pad'], 'Mfx Send Level': ['fx', 'MFX send', 'Mix', 'pad'],
      'Eq Switch': ['eq', 'Switch', 'Equalizer', 'pad'], 'Eq Low Freq': ['eq.lf', 'Low freq', 'Equalizer', 'pad'], 'Eq Low Gain': ['eq.lg', 'Low gain', 'Equalizer', 'pad'], 'Eq Mid Freq': ['eq.mf', 'Mid freq', 'Equalizer', 'pad'], 'Eq Mid Q': ['eq.mq', 'Mid Q', 'Equalizer', 'pad'], 'Eq Mid Gain': ['eq.mg', 'Mid gain', 'Equalizer', 'pad'], 'Eq High Freq': ['eq.hf', 'High freq', 'Equalizer', 'pad'], 'Eq High Gain': ['eq.hg', 'High gain', 'Equalizer', 'pad'],
    },
    cells: ['Pan', 'Room Send Level', 'Overhead Send Level', 'Mfx Send Level'],
    common: {
      'Kit Volume': ['volume', 'Kit volume', 'Kit', 'kit'], 'Xstick Volume': ['xstick.level', 'Cross stick volume', 'Snare', 'kit'], 'Pedal HH Volume': ['pedal', 'Pedal volume', 'Hi-hat', 'kit'], 'HH Open/Close Balance': ['hhbal', 'Open/close balance', 'Hi-hat', 'kit', 'Below 0: the open hi-hat is softer than the closed one'],
      'Overhead Type': ['overhead.type', 'Type', 'Overhead', 'room'],
    },
    blocks: [['room', 'room', 'Room', 'room.', {}], ['overhead', 'room', 'Overhead', 'overhead.', {}]],
    first: [1, 20, 21, 44, 46, 47, 71, 72, 94, 95, 96, 97, 82, 83, 84], notes: [36, 38, 40, 48, 45, 43, 46, 26, 49, 55, 57, 52, 51, 59, 53], moreNotes: { 'Note SNARE (XSTICK)': 37, 'Note HI-HAT CLOSE (BOW)': 42, 'Note HI-HAT CLOSE (EDGE)': 22, 'Note HI-HAT PEDAL': 44 },
  },
  trigger: {
    inputs: PADS, type: 'Type', usual: { KICK: 'KD10', SNARE: 'PDX12', TOM1: 'PDX8', TOM2: 'PDX8', TOM3: 'PDX8', 'HI-HAT': 'VH10', CRASH1: 'CY12C', CRASH2: 'CY12C', RIDE: 'CY13R' },
    rows: {
      Type: ['type', 'Pad type', 'Input', 'The TD-07 may set other values with it: they are read again'], Sens: ['sens', 'Sensitivity', 'Basic'], Threshold: ['threshold', 'Threshold', 'Basic', 'Hits softer than this make no sound'], Curve: ['curve', 'Curve', 'Basic', 'How the strike force becomes loudness'], 'Rim Gain': ['rim', 'Rim gain', 'Basic', 'Loudness of the rim or edge against the strike force'], 'Head/Rim Adjust': ['headrim', 'Head/rim adjust', 'Basic', 'Raise it when a hard hit on the head sounds the rim'],
      'Scan Time': ['scan', 'Scan time', 'Advanced'], 'Mask Time': ['mask', 'Mask time', 'Advanced', 'Raise it when one hit of the kick sounds twice'], 'Retrigger Cancel': ['retrig', 'Retrigger cancel', 'Advanced'],
    },
    misc: { 'HH Foot Splash Sens': ['Foot splash sensitivity', 'Hi-hat', 'How easily the pedal makes a foot splash'], 'XStick Sens': ['Cross stick sensitivity', 'Snare', 'Higher: the cross stick sounds more easily'], 'CR2 Usage': ['CR2 jack', 'Ride', 'CR2: a second crash. RDB: the bell of the ride'] },
  },
  setup: { layout: [['Metronome', 0, 'click'], ['SetupMisc', at(1), 'usb']], blocks: [['click', 'Metronome', 'click.', {}], ['usb', 'USB audio', '', { 'USB Audio Input Gain': 'Input gain', 'USB Audio Output Gain': 'Output gain' }]] },
});

const { def, test } = vdef({
  P, model: [0, 0, 0, 0x75], kits: 50, seconds: 3, identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x75, 0x03, 0, 0, 0, 0, 0, 0, 0xf7],
  sections: [['pads', 'Pads'], ['pad', 'Pad'], ['kit', 'Kit'], ['room', 'Room'], ['fx', 'Effects'], ['midi', 'MIDI']],
  cards: ['Pad', 'Instrument', 'V-Edit', 'Transient', 'Mix', 'Equalizer', 'Kit', 'Snare', 'Hi-hat', 'Room', 'Overhead', 'Multi-effect', 'Multi-effect steps'],
  groupInfo: { Transient: { envelope: false }, Room: { envelope: false } },
  columns: [['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['room', 'Room'], ['overhead', 'Overhead'], ['fx', 'MFX send']], kitNote: 'V-Edit, transient and equalizer are on the Pad tab.',
  triggerCards: ['Snare', 'Hi-hat', 'Ride'], setupCards: ['Metronome', 'USB audio'], setupNote: 'MIDI, Bluetooth and the rest can only be set on the unit.',
  midi: { where: '[SETUP], MIDI', receive: 'SysEx Rx', transmit: 'SysEx Tx', notes: 'Tx/Rx Sw' },
  translate: {
    family: 'roland-td-07', room: 'Room Send Level', firstFor: (note) => FIRST_FOR.find(([n]) => n.includes(note))?.[1] ?? 113, spare: [], also: { 35: 0, 37: 2, 42: 6, 44: 6, 50: 3, 47: 4, 41: 5 },
    effects: (d, { KIT, get }) => { const o = KIT.at('room'); return d[o] ? { reverb: { type: get(d, o + 5, 4) >= 12 ? 'Hall' : 'Room', level: Math.min(1, linear(get(d, o + 1, 4, true))) } } : {}; },
  },
  coverage: 'Edits the 50 kits (15 sounds with V-Edit, transient, equalizer, room, overhead, 30 multi-effects), the triggers and the setup in the memory of the TD-07. Built from Roland\'s documents: the OS is encrypted. Not checked on hardware.',
  midiNotes: ['Each pad sends and is played by the note set in the kit. The hi-hat has notes for open, closed and pedal.', 'Program changes select the kits.'],
});
export { def };
export const _test = { ...test, PAGES };
export default def;
