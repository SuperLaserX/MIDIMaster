// Roland TD-50 (V-Drums sound module, 2016): kits, set lists, trigger banks and the setup over SysEx, on roland-td-mem.js. Built from Roland's MIDI Implementation 1.01 (2021), the Data List and the
// Reference Manual; the program that runs the unit is encrypted: nothing here was checked against it, nor on a unit. docs/devices/roland-td50.md.
import { tdMemory, NO_CURVE } from './roland-td-mem.js';
import { P } from './roland-td50-params.js';

const REVERB = 29, REV = P.KIT.at('reverb'); // the reverb send in the block of a sound, the reverb block
export const { def, _test } = tdMemory(P, {
  name: 'TD-50', model: [0, 0, 0, 0x24],
  identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x24, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0xf7], // as printed, software revision included
  sections: [['pads', 'Pads'], ['pad', 'Pad'], ['sub', 'Sub instrument'], ['kit', 'Kit'], ['room', 'Ambience'], ['fx', 'Effects'], ['master', 'Master'], ['midi', 'MIDI']],
  cards: ['Pad', 'Instrument', 'V-Edit', 'Microphones', 'Transient', 'Mix', 'Compressor', 'Equalizer', 'Control', 'Layer', 'Sub instrument', 'Sub V-Edit', 'Sub microphones', 'Sub transient', 'Kit', 'Snare', 'Hi-hat', 'Room', 'Reverb', 'Stereo enhancer', 'MFX 1', 'MFX 2', 'MFX 3', 'Master compressor', 'Master equalizer'],
  groupInfo: { Reverb: NO_CURVE }, columns: P.COLUMNS,
  setupNote: 'The TD-50 keeps changes when you turn it off with its [POWER] button. MIDI, pedals and pad switches can only be set on the unit.',
  translate: { family: 'roland-td-50', send: REVERB, spare: [20, 22, 24, 26, 21, 23, 25, 27], room: (d) => (d[REV] ? { type: d[REV + 1] === 4 ? 'Plate' : d[REV + 1] > 1 ? 'Hall' : 'Room', at: REV + 10 } : null) },
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: '[SETUP], MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: '[SETUP], MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: '[SETUP], MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the 100 kits (28 sounds with sub instruments, V-Edit, microphones, equalizers, compressors, ambience, three multi-effects), set lists, trigger banks and the setup in the memory of the TD-50. Built from Roland\'s documents: the OS is encrypted. Not checked on hardware.',
  midiNotes: ['Each pad sends and is played by the note set in the kit; the pedal position is a control change chosen in the MIDI setup of the unit.', 'Program changes select kits by the table in the MIDI setup of the unit.'],
});
export default def;
