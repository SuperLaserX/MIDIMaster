// Yamaha Motif ES (6, 7, 8), OS 1.08: voices, drum voices, performances, the mixing of songs and patterns, masters and the system settings,
// live over MIDI (docs/devices/yamaha-motif-es.md).
import * as map from './yamaha-motif-es-map.js';
import { motifDevice, cardFiles } from './yamaha-motif-device.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { motifHost } from './yamaha-plg-board.js';

const PRESETS = [0, 1, 2, 3, 4, 5].map((i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i }));
const def = motifDevice({
  id: 'yamaha-motif-es', name: 'Motif ES', model: [0x7f, 0], map: { ...map, blocks: map.BLOCKS },
  keepEdits: true, modes: { voice: 0, drum: 0, performance: 1, master: 4 }, readModes: { mixing: 3 },
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x6b, 5, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the Motif ES live: voices with all four elements, drum voices with their 73 keys, performances, the mixing of the selected song or pattern, masters and the system settings, all with their effects; reads all memories and stores the user ones. Songs, patterns, phrases, arpeggios and waveforms (as WAV) are edited in the files of its card (.W7, .W8), which no MIDI message carries. Checked with its own OS in an emulator, not on hardware. For a PLG100-XG board: Show all engines, under the name of the unit.',
  /** Bank select of the parts and of Voice mode; count: programs in the bank; part: false, only for parts' lists when true. */
  banks: [
    { msb: 63, lsb: 8, label: 'User 1', object: 'voice', bank: 8 }, { msb: 63, lsb: 9, label: 'User 2', object: 'voice', bank: 9 }, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 6 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 64 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 50, label: 'Sample voices', object: 'sample', bank: 0 }, { msb: 63, lsb: 60, label: 'Mixing voices', object: 'mixing voice', bank: 0, count: 16 }, { msb: 63, lsb: 64, label: 'User performances', object: 'performance', bank: 0x40, part: false },
  ],
  performanceBank: 63 << 8 | 64,
  // what only its card files hold
  ...cardFiles(async () => (await import('./yamaha-motif-es-card.js')).card, ['song', 'pattern', 'phrases', 'arpeggios', 'samples', 'sounds', 'disk']),
  // [bank, label, second header byte, how many, may be stored, first number]
  voices: [[8, 'User 1', 8, 128, true], [9, 'User 2', 9, 128, true], ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [6, 'GM', 6, 128]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 64], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x40, 'User performances', 0x40, 128, true]], masters: [[0x70, 'User masters', 0x70, 128, true]],
  unitSetup: [
    { name: 'Device No.', value: 'all, or this editor\'s device number', where: 'UTILITY, F5 MIDI, SF1', need: 'everything this editor does.', required: true, more: 'off: the Motif ES neither answers nor takes a change.' },
    { name: 'Receive Bulk', value: 'on', where: 'UTILITY, F5 MIDI, SF2', need: 'sending whole sounds and storing.', required: true },
    { name: 'MIDI IN/OUT', value: 'MIDI, USB or mLAN: the connection in use', where: 'UTILITY, F5 MIDI, SF4', need: 'everything this editor does.', required: true },
    { name: 'Bank Select and Program Change', value: 'on', where: 'UTILITY, F5 MIDI, SF2', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
    { name: 'Mode', value: 'Song or Pattern', where: 'the mode buttons', when: 'for the song / pattern mixing', need: 'sending a mixing.', more: 'The other pages set the mode of the unit themselves (Get, Send). A sound edited on the unit and not stored is then lost.' },
  ],
});

// the plug-in boards it can carry by its manual (docs/devices/yamaha-motif-es.md)
const host = motifHost(def, 'Motif ES', 3, 'DEVNO.');
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'Motif ES', host), 'Motif ES', host), 'Motif ES', host), 'Motif ES', host), 'Motif ES', host);
