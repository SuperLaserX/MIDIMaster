// Yamaha MX49 and MX61, OS 1.01: the voices and drum voices of its parts, performances of 16 parts, the templates of the DAW remote and the
// system settings, live over MIDI (docs/devices/yamaha-mx49.md).
import * as map from './yamaha-mx49-map.js';
import { ARPS } from './yamaha-mx49-arps.js';
import { MX_LABELS } from './yamaha-xs-labels.js';
import { MX_FORMATS, MX_REACH, MX_FILTERS } from './yamaha-xs-show.js';
import { xsDevice } from './yamaha-xs-device.js';
import { cardFiles } from './yamaha-motif-device.js';

const PRESETS = Array.from({ length: 8 }, (_, i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i, count: i < 7 ? 128 : 82 }));
let pattern = 0;
const PATTERNS = map.PATTERNS.flatMap(([group, names]) => names.map((t) => [pattern, `${String(++pattern).padStart(3, '0')} ${group}: ${t}`]));
/** The blocks of each object, in the order the unit sends them. */
const OBJECTS = {
  voice: { header: [0x0f, 0], blocks: ['400000', '400300', '400600', '403000', [8, ['410000']], [8, ['420000']]] },
  drum: { header: [0x2f, 0], blocks: ['460000', '460300', '460800', '463000', [73, ['470000']]] },
  performance: { header: [0x5f, 0], blocks: ['360000', '360100', '360200', '361000', '363000', [16, ['370000']], [16, ['380000']]] },
  remote: { header: [0x6f, 0], blocks: ['010000', [12, ['011000']]] },
  system: { header: null, blocks: ['000000', '000500', '000600', '003000'] },
};
/** What a voice only keeps for the part that selects it (its arpeggio too): the unit takes it with the whole voice only, and it does not sound before. */
const FOR_PART = { 400000: new Set([0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x28, 0x29, 0x2a, 0x2b, 0x38, 0x39, 0x41, 0x44, 0x45, 0x47, 0x48]), 460000: new Set([0x21, 0x22, 0x2a, 0x2b, 0x38, 0x39, 0x41, 0x42]) };
const common = (p) => !!FOR_PART[p.block?.base]?.has(p.off), stored = (p) => common(p) || /^4[06]3000$/.test(p.block?.base);
const KEPT = 'The tabs Arpeggio and Part settings hold what a part takes from a stored voice when the voice is selected: store it and select it to hear them, or set them in the part on the Performance page.';

export default xsDevice({
  id: 'yamaha-mx49', name: 'MX', model: [0x7f, 0x17], objects: OBJECTS, map, labels: MX_LABELS, formats: MX_FORMATS, filters: MX_FILTERS, reach: MX_REACH, single: true, arps: ARPS, patterns: PATTERNS,
  insertions: 4, parts: 16, nameLen: 10, port: 0x18, toPart: true, anyMode: true, demoWaves: { voice: [1, 18, 60, 120, 300, 420, 600, 700], drum: [1084, 1120, 1180, 1240, 1300] },
  arpParts: 2, sectionOf: (key, p) => (common(p) ? 'part' : null), kept: (_key, p) => stored(p), pageNotes: { voice: KEPT, drum: KEPT },
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x47, 6, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the MX49 and MX61 live: performances of 16 parts with their effects, arpeggios and rhythm pattern, the voice of each part with all eight elements, drum voices with their 73 keys, the DAW remote templates and the system settings; reads all memories and stores the user ones; opens and saves the file of its USB device (.X5A). Checked with its own OS in an emulator, not on hardware.',
  banks: [
    { msb: 63, lsb: 8, label: 'User', object: 'voice', bank: 0xa }, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 9 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 8 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 60 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
  ],
  ...cardFiles(async () => (await import('./yamaha-mx49-card.js')).card, ['sounds', 'disk']),
  // [bank, label, second header byte, how many, may be stored]
  voices: [[0xa, 'User voices', 0xa, 128, true], ...PRESETS.map((p) => [p.bank, p.label, p.bank, p.count]), [9, 'GM', 9, 128]],
  drums: [[0x28, 'User drums', 0x28, 8, true], [0x20, 'Preset drums', 0x20, 60], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x50, 'User performances', 0x50, 128, true]], remotes: [[0x60, 'DAW remote templates', 0x60, 50, true]],
  unitSetup: [
    { name: 'MIDI IN/OUT', value: 'MIDI or USB: the connection in use', where: 'UTILITY, 02:MIDI', need: 'everything this editor does.', required: true },
    { name: 'DeviceNo', value: 'all, or this editor\'s device number', where: 'UTILITY, 02:MIDI', need: 'everything this editor does.', required: true, more: 'off: the MX neither answers nor takes a change.' },
    { name: 'RcvBulk', value: 'on', where: 'UTILITY, 02:MIDI', need: 'sending whole sounds and storing.', required: true },
    { name: 'BankSel and PgmChange', value: 'on', where: 'UTILITY, 02:MIDI', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
  ],
  systemStore: 'UTILITY, STORE',
});
