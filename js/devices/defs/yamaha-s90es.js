// Yamaha S90 ES, OS 1.03: voices, drum voices, performances, Multis, masters and the system settings, live over MIDI (docs/devices/yamaha-s90es.md).
import { map } from './yamaha-s90es-map.js';
import { motifDevice, cardFiles } from './yamaha-motif-device.js';
import { choice } from './yamaha-motif-show.js';
import { changedLabels } from './yamaha-motif-labels.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { motifHost } from './yamaha-plg-board.js';

const PRESETS = [0, 1, 2, 3].map((i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i }));
const FORMATS = { pedal: choice(['foot controller 3 (half damper on)', 'foot controller 3 (half damper off)', 'foot controller 4 / 5']), masterMode: { options: () => [[0, 'Voice'], [1, 'Performance'], [3, 'Multi / sequence play']] } };
const sliders = (group) => ({ 34: ['Control slider function', group] });
const def = motifDevice({
  id: 'yamaha-s90es', name: 'S90 ES', model: [0x7f, 1], map: { ...map, formats: FORMATS }, anyMode: true, knob: 'Slider',
  keepEdits: true, modes: { voice: 0, drum: 0, performance: 1, mixing: 3, master: 4 },
  labels: changedLabels({ 407000: sliders('Control sliders'), 467000: sliders('Control sliders'), 300000: sliders('Control sliders'), 360000: sliders('Control sliders'), 330000: { 12: ['Control sliders', 'Memory'] } }),
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x32, 6, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the S90 ES live: voices with all four elements, drum voices with their 73 keys, performances, Multis, masters and the system settings, all with their effects; reads all memories and stores the user ones. Arpeggios and the chain of Sequence Play are edited in the files of its USB device (.S7A, .S7C), which no MIDI message carries. Checked with its own OS in an emulator, not on hardware. For a PLG100-XG board: Show all engines, under the name of the unit.',
  banks: [
    { msb: 63, lsb: 8, label: 'User 1', object: 'voice', bank: 8 }, { msb: 63, lsb: 9, label: 'User 2', object: 'voice', bank: 9 }, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 6 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 64 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 64, label: 'User performances', object: 'performance', bank: 0x40, part: false }, { msb: 63, lsb: 65, label: 'User Multis', object: 'mixing', bank: 0x41, count: 64, part: false },
  ],
  performanceBank: 63 << 8 | 64, multiBank: 63 << 8 | 65,
  ...cardFiles(async () => (await import('./yamaha-s90es-card.js')).card, ['play', 'arpeggios', 'sounds', 'disk']), // what only its files hold
  voices: [[8, 'User 1', 8, 128, true], [9, 'User 2', 9, 128, true], ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [6, 'GM', 6, 128]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 64], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x40, 'User performances', 0x40, 128, true]], multis: [[0x41, 'User Multis', 0x41, 64, true]], masters: [[0x70, 'User masters', 0x70, 128, true]],
  unitSetup: [
    { name: 'Device No.', value: 'all, or this editor\'s device number', where: 'UTILITY, F5 MIDI, SF1', need: 'everything this editor does.', required: true, more: 'off: the S90 ES neither answers nor takes a change.' },
    { name: 'Receive Bulk', value: 'on', where: 'UTILITY, F5 MIDI, SF2', need: 'sending whole sounds and storing.', required: true },
    { name: 'MIDI IN/OUT', value: 'MIDI, USB or mLAN: the connection in use', where: 'UTILITY, F5 MIDI, SF4', need: 'everything this editor does.', required: true },
    { name: 'Bank Select and Program Change', value: 'on', where: 'UTILITY, F5 MIDI, SF2', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
  ],
});

// the plug-in boards it can carry by its manual (docs/devices/yamaha-s90es.md)
const host = motifHost(def, 'S90 ES', 3, 'DEVNO.');
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'S90 ES', host), 'S90 ES', host), 'S90 ES', host), 'S90 ES', host), 'S90 ES', host);
