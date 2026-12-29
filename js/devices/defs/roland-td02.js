// Roland TD-02 (V-Drums sound module of the TD-02K / TD-02KV): the kit choice, metronome and triggers over SysEx. Its kits cannot be edited over MIDI: the map has none. Built from Roland's MIDI Implementation
// 1.00 (2022) and the Owner's Manual; the program that runs the unit is encrypted: nothing here was checked against it, nor on a unit. docs/devices/roland-td02.md.
import * as data from './roland-td02-data.js';
import { at, list, vkit } from './roland-td-vkit.js';
import { vdef } from './roland-td-vdef.js';

const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE'];
/** The names in the Owner's Manual. */
export const KITS = ['Acoustic Jam', 'Home Studio', 'Big Rock', 'Rock Star', 'Classic Rock', 'Metal Beast', 'Funky', 'Funk Soul', 'Jazz Lounge', 'Jazz Legend', 'Pop Club', 'Hyper Attack', 'Stadium', 'House Party', 'Electronic', 'Percussion'];

const P = vkit({
  name: 'TD-02', data,
  trigger: {
    inputs: PADS, type: 'Type', usual: { KICK: 'KD10', SNARE: 'PDX8', TOM1: 'PDX8', TOM2: 'PDX8', TOM3: 'PDX8', 'HI-HAT': 'CY5', CRASH1: 'CY8', CRASH2: 'CY8', RIDE: 'CY8' },
    rows: {
      Type: ['type', 'Pad type', 'Input', 'The TD-02 may set other values with it: they are read again'], Sens: ['sens', 'Sensitivity', 'Basic'], Threshold: ['threshold', 'Threshold', 'Basic', 'Hits softer than this make no sound'], Curve: ['curve', 'Curve', 'Basic', 'How the strike force becomes loudness'], 'Rim Gain': ['rim', 'Rim gain', 'Basic', 'Loudness of the rim or edge against the strike force'], 'Head/Rim Adjust': ['headrim', 'Head/rim adjust', 'Basic', 'Raise it when a hard hit on the head sounds the rim'],
      'Scan Time': ['scan', 'Scan time', 'Advanced'], 'Mask Time': ['mask', 'Mask time', 'Advanced', 'Raise it when one hit of the kick sounds twice'], 'Retrigger Cancel': ['retrig', 'Retrigger cancel', 'Advanced'],
    },
    misc: { 'HH Foot Splash Sens': ['Foot splash sensitivity', 'Hi-hat', 'How easily the pedal makes a foot splash'], 'XStick Sens': ['Cross stick sensitivity', 'Snare', 'Higher: the cross stick sounds more easily'], CR2Usage: ['CR2 jack', 'Ride', 'CR2: a second crash. RDB: the bell of the ride'] },
  },
  setup: {
    layout: [['Current', 0, 'current'], ['Metronome', at(128 * 128), 'click']],
    blocks: [['current', 'Drum kit', 'kit.', { KitNum: 'Kit' }, () => ({ KitNum: { options: list(KITS).map(([i, n]) => [i, `${i + 1} ${n}`]), control: 'list', format: undefined, help: 'The TD-02 plays this kit at once' } })], ['click', 'Metronome', 'click.', {}]],
  },
});
const { def, test } = vdef({
  P, model: [0, 0, 0, 0, 0x1e], kits: KITS.length, identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x1e, 0x04, 0, 0, 0, 0, 0, 0, 0xf7],
  triggerCards: ['Snare', 'Hi-hat', 'Ride'], setupCards: ['Drum kit', 'Metronome'], setupNote: 'The sounds of a kit can only be changed on the unit: MIDI does not reach them.',
  midi: { where: '[MENU], MIDI', receive: 'SysEx Rx', transmit: 'TxEditData', notes: 'Tx/Rx Sw' },
  coverage: 'Selects the 16 kits and edits the metronome and the triggers of the TD-02. MIDI does not reach the sounds of a kit. Built from Roland\'s documents: the OS is encrypted. Not checked on hardware.',
  midiNotes: ['The notes of the pads are set on the unit, under NOTE NO.', 'Program changes select the kits.'],
});
export { def };
export const _test = { ...test, KITS };
export default def;
