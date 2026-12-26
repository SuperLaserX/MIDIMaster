// Yamaha MO6 and MO8, OS 1.02: voices, drum voices, performances, the mixing of songs and patterns, masters and the system settings, live over
// MIDI (docs/devices/yamaha-mo6.md). The Motif ES's sounds without plug-in boards, audio inputs and samples.
import { map } from './yamaha-mo6-map.js';
import { motifDevice, cardFiles } from './yamaha-motif-device.js';
import { MO_OBJECTS } from './yamaha-motif-family.js';
import { changedLabels } from './yamaha-motif-labels.js';

const PRESETS = [0, 1, 2, 3].map((i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i }));
const ms = { show: (v) => `${v} ms`, parse: (t) => parseInt(t, 10) };
export default motifDevice({
  id: 'yamaha-mo6', name: 'MO6 / MO8', model: [0x7f, 0], map: { ...map, formats: { ms1: ms } }, objects: MO_OBJECTS, anyMode: true, insertions: 3,
  keepEdits: true, modes: { voice: 0, drum: 0, performance: 1, master: 4 }, readModes: { mixing: 3 },
  labels: changedLabels({ 320000: {
    c: ['Switches 2', 'Transmit', { bits: [[0, 'Volume'], [1, 'Pan'], [3, 'Bank to MIDI'], [4, 'Program to MIDI'], [6, 'Pitch bend']] }],
    d: ['Switches 3', 'Transmit', { bits: [[4, 'Mod wheel'], [2, 'Foot controller 1'], [1, 'Footswitch'], [6, 'Knob'], [5, 'Slider']] }],
  } }),
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x34, 6, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the MO6 and MO8 live: voices with all four elements, drum voices with their 73 keys, performances, the mixing of the selected song or pattern, masters and the system settings, all with their effects; reads all memories and stores the user ones. Songs, patterns, phrases and arpeggios are edited in the files of its USB device (.M7A, .W7), which no MIDI message carries. Checked with its own OS in an emulator, not on hardware.',
  banks: [
    { msb: 63, lsb: 8, label: 'User 1', object: 'voice', bank: 8 }, { msb: 63, lsb: 9, label: 'User 2', object: 'voice', bank: 9 }, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 6 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 64 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 60, label: 'Mixing voices', object: 'mixing voice', bank: 0, count: 16 },
    { msb: 63, lsb: 64, label: 'User performances 1', object: 'performance', bank: 0x40, part: false }, { msb: 63, lsb: 65, label: 'User performances 2', object: 'performance', bank: 0x41, part: false },
  ],
  performanceBank: 63 << 8 | 64,
  ...cardFiles(async () => (await import('./yamaha-mo6-card.js')).card, ['song', 'pattern', 'phrases', 'arpeggios', 'sounds', 'disk']), // what only its files hold
  voices: [[8, 'User 1', 8, 128, true], [9, 'User 2', 9, 128, true], ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [6, 'GM', 6, 128]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 64], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x40, 'User performances 1', 0x40, 128, true], [0x41, 'User performances 2', 0x41, 128, true]], masters: [[0x70, 'User masters', 0x70, 128, true]],
  unitSetup: [
    { name: 'Device No.', value: 'all, or this editor\'s device number', where: 'UTILITY, F5 MIDI, SF1', need: 'everything this editor does.', required: true, more: 'off: the unit neither answers nor takes a change.' },
    { name: 'Receive Bulk', value: 'on', where: 'UTILITY, F5 MIDI, SF2', need: 'sending whole sounds and storing.', required: true },
    { name: 'MIDI IN/OUT', value: 'MIDI or USB: the connection in use', where: 'UTILITY, F5 MIDI, SF4', need: 'everything this editor does.', required: true },
    { name: 'Bank Select and Program Change', value: 'on', where: 'UTILITY, F5 MIDI, SF2', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
    { name: 'Mode', value: 'Song or Pattern', where: 'the mode buttons', when: 'for the song / pattern mixing', need: 'sending a mixing.', more: 'The other pages set the mode of the unit themselves (Get, Send). A sound edited on the unit and not stored is then lost.' },
  ],
});
