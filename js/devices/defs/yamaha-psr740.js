// Yamaha PSR-740, from its owner's manual, the lists in its flash chips and its program's MIDI side (docs/devices/yamaha-psr740.md).
import * as data from './yamaha-psr740-data.js';
import * as fxData from './yamaha-psr740-fx-data.js';
import { GENERATION, arrangerDevice } from './yamaha-xg-arranger-device.js';

const ABCD = (at, name) => ['A', 'B', 'C', 'D'].map((l, i) => [at + i, `${name} ${l}`]);
const SECTIONS = [[127, 'None yet'], ...ABCD(0, 'Intro'), ...ABCD(4, 'Count Intro'), ...ABCD(8, 'Main'), ...ABCD(16, 'Fill In'), ...ABCD(24, 'Break Fill In'), ...ABCD(32, 'Ending'), ...ABCD(36, 'Simple Ending')];
const base = arrangerDevice({
  id: 'yamaha-psr740', name: 'PSR-740', source: 'Made from Yamaha\'s manual and checked with the MIDI part of the unit\'s own program in our emulator', gen: 8000, data, mask: 1, fxData, fx: '740', insertions: 4, dsp: 0,
  noInst: true, omit: [...GENERATION[8000].omit, 0x35], switches: false, volumeMode: true, chords: false, clock: false, sections: SECTIONS, harmonyParts: [[0, 'Right 1'], [1, 'Right 2'], [2, 'Left'], [4, 'Upper']],
  unitSetup: [
    { name: 'MIDI Template', value: 'XG MODULE', where: 'FUNCTION, MIDI, MIDI Template', need: 'the 16 parts to play on their MIDI channels.', required: true },
    { name: 'HOST SELECT switch', value: 'MIDI', when: 'with MIDI cables', need: 'the MIDI connectors to work.', required: true },
  ],
});
const OWN = new Set([0x13, 0x14]);
/** The own messages that the manual describes; 73 01 61 makes the unit ignore Start until it is switched off, others are unknown. */
const known = (raw) => raw[2] === 0x7e ? (raw[3] === 0 && raw.length === 7) || (raw[3] === 1 && raw.length === 9) : raw[3] === 1 && ((raw.length === 6 && OWN.has(raw[4])) || (raw[4] === 6 && raw[5] === 0x0b) || (raw[4] === 0x11 && (raw[6] === 0x45 || (raw[6] === 0x50 && [0, 1, 0x10, 0x11, 0x12].includes(raw[7])))));
const unknownOwn = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] === 0x73 || raw[2] === 0x7e) && !known(raw) ? 'an unknown message for this unit' : null);

export default { ...base, neverSend: (raw) => unknownOwn(raw) ?? base.neverSend(raw), skipOnSend: (raw) => unknownOwn(raw) ?? base.skipOnSend(raw) };
