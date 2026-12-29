// Roland TD-27 (V-Drums sound module, 2020): kits, set lists, trigger banks and the setup over SysEx, on roland-td-mem.js (shared with the TD-50). Built from Roland's MIDI Implementation 2.00 (2022)
// and the Data List; the program that runs the unit was not read: nothing here was checked against it, nor on a unit. docs/devices/roland-td27.md.
import { tdMemory, NO_CURVE } from './roland-td-mem.js';
import { P } from './roland-td27-params.js';

const ROOM = P.KIT.at('room');
export const { def, _test } = tdMemory(P, {
  name: 'TD-27', model: [0, 0, 0, 0x63],
  identity: [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x63, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0xf7], // as explained in the document, software revision included
  sections: [['pads', 'Pads'], ['pad', 'Pad'], ['sub', 'Sub instrument'], ['kit', 'Kit'], ['overhead', 'Overhead'], ['room', 'Room'], ['fx', 'Effects'], ['master', 'Master'], ['midi', 'MIDI']],
  cards: ['Pad', 'Instrument', 'V-Edit', 'Transient', 'Mix', 'Compressor', 'Equalizer', 'Control', 'Layer', 'Sub instrument', 'Sub V-Edit', 'Sub transient', 'Kit', 'Snare', 'Hi-hat', 'Overhead', 'Filter 1', 'Filter 2', 'Filter 3', 'Filter 4', 'Pre limiter', 'Post equalizer', 'Total compressor', 'Room', 'MFX 1', 'MFX 2', 'MFX 3', 'Master compressor', 'Master equalizer'],
  groupInfo: { Room: NO_CURVE, 'Pre limiter': NO_CURVE, 'Total compressor': NO_CURVE, 'Post equalizer': { envelope: false, eq: { bands: [{ type: 'lowshelf', label: 'Low', freq: 'oh.eq_low_freq', gain: 'oh.eq_low_gain' }, { type: 'peak', label: 'Mid', freq: 'oh.eq_mid_freq', gain: 'oh.eq_mid_gain', q: 'oh.eq_mid_q' }, { type: 'highshelf', label: 'High', freq: 'oh.eq_high_freq', gain: 'oh.eq_high_gain' }] } }, 'Filter 1': { ...NO_CURVE, note: 'Between the pads and the overhead microphones. Each pad chooses one of the four, or none (BYPASS).' } }, columns: P.COLUMNS,
  setupNote: 'The TD-27 keeps changes when you turn it off. MIDI, pedals and pad switches can only be set on the unit.',
  translate: { family: 'roland-td-27', send: 33, spare: [18, 20, 22, 19, 21, 23], room: (d) => (d[ROOM] ? { type: !d[ROOM + 1] ? 'Room' : d[ROOM + 9] === 4 ? 'Plate' : d[ROOM + 9] > 1 ? 'Hall' : 'Room', at: ROOM + 2 } : null) },
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: '[SYSTEM], MIDI, BASIC tab', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Tx/Rx Sw', value: 'ON', where: '[SYSTEM], MIDI, BASIC tab', need: 'any MIDI message in and out.', required: true },
    { name: 'Device ID', value: '17', where: '[SYSTEM], MIDI, BASIC tab', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: '[SYSTEM], MIDI, BASIC tab', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the 100 kits (24 sounds with sub instruments, V-Edit, transients, equalizers, compressors, overhead microphones, room or reverb, three multi-effects), set lists, trigger banks and the setup in the memory of the TD-27. Built from Roland\'s documents. Not checked on hardware.',
  more: { fromDocs: true },
  midiNotes: ['Each pad sends and is played by the note set in the kit.', 'Program changes 1-100 select the kits when Program Change Rx is ON.'],
});
export default def;
