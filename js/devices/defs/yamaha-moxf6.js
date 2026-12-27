// Yamaha MOXF6 and MOXF8, OS 1.12: voices, drum voices, performances, the mixing of songs and patterns, masters, the templates of the DAW remote
// and the system settings, live over MIDI (docs/devices/yamaha-moxf6.md).
import * as map from './yamaha-moxf6-map.js';
import { ARPS } from './yamaha-moxf6-arps.js';
import { MOXF_LABELS } from './yamaha-xs-labels.js';
import { MOXF_FORMATS } from './yamaha-xs-show.js';
import { xsDevice } from './yamaha-xs-device.js';
import { cardFiles } from './yamaha-motif-device.js';

const PRESETS = Array.from({ length: 9 }, (_, i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i })), USER = [1, 2, 3].map((n) => ({ msb: 63, lsb: 8 + n, label: `User ${n}`, object: 'voice', bank: 9 + n }));
const PARTS = ['Volumes of the parts', 'Pans of the parts'];
export default xsDevice({
  id: 'yamaha-moxf6', name: 'MOXF', model: [0x7f, 0x1c], product: 0, map, labels: MOXF_LABELS, formats: MOXF_FORMATS, arps: ARPS, insertions: 8, port: 0x18, userWaves: 2048,
  knobs: { voice: ['Levels of elements 1 to 4', 'Levels of elements 5 to 8'], drum: ['Volume on all knobs', 'Volume on all knobs'], performance: PARTS, mixing: PARTS },
  modes: { voice: 0, drum: 0, performance: 1, mixing: 3, master: 4 }, anyMode: true, needsMode: ['master'], keepEdits: true,
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x4c, 6, 1, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the MOXF6 and MOXF8 live: voices with all eight elements, drum voices with their 73 keys, performances, the mixing of the selected song or pattern, masters, the DAW remote templates and the system settings, all with their effects and arpeggios; reads all memories and stores the user ones. Songs, patterns, phrases and arpeggios are edited in the files of its USB device (.X6A, .X6S, .X6P, .X6G, .X6V), which no MIDI message carries. Not included: the waveforms of the flash memory module. Checked with its own OS in an emulator, not on hardware.',
  banks: [
    ...USER, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 9 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 64 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 60, label: 'Mixing voices', object: 'mixing voice', bank: 0, count: 16 },
    { msb: 63, lsb: 64, label: 'User performances 1', object: 'performance', bank: 0x40, part: false }, { msb: 63, lsb: 65, label: 'User performances 2', object: 'performance', bank: 0x41, part: false },
  ],
  performanceBank: 63 << 8 | 64,
  ...cardFiles(async () => (await import('./yamaha-moxf6-card.js')).card, ['song', 'pattern', 'phrases', 'arpeggios', 'sounds', 'disk']), // what only its files hold
  // [bank, label, second header byte, how many, may be stored]
  voices: [...USER.map((u) => [u.bank, u.label, u.bank, 128, true]), ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [9, 'GM', 9, 128]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 64], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x40, 'User performances 1', 0x40, 128, true], [0x41, 'User performances 2', 0x41, 128, true]], masters: [[0x70, 'User masters', 0x70, 128, true]], remotes: [[0x60, 'DAW remote templates', 0x60, 50, true]],
  unitSetup: [
    { name: 'DeviceNo.', value: 'all, or this editor\'s device number', where: 'UTILITY, F6 MIDI, SF1 CH', need: 'everything this editor does.', required: true, more: 'off: the MOXF neither answers nor takes a change.' },
    { name: 'MIDI IN/OUT', value: 'MIDI or USB: the connection in use', where: 'UTILITY, F6 MIDI, SF4 OTHER', need: 'everything this editor does.', required: true },
    { name: 'RcvBulk', value: 'on', where: 'UTILITY, F6 MIDI, SF2 SWITCH', need: 'sending whole sounds and storing.', required: true },
    { name: 'BankSel and PgmChange', value: 'on', where: 'UTILITY, F6 MIDI, SF2 SWITCH', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
    { name: 'BasicRcvCh', value: 'the channel of this editor', where: 'UTILITY, F6 MIDI, SF1 CH', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
  ],
});
