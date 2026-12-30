// Yamaha Motif ES Rack, OS 1.03: voices, drum voices, performances, Multis and the system settings, live over MIDI
// (docs/devices/yamaha-motif-es-rack.md).
import { map } from './yamaha-motif-es-rack-map.js';
import { motifDevice } from './yamaha-motif-device.js';
import { choice, ccText } from './yamaha-motif-show.js';
import { RACK_OBJECTS } from './yamaha-motif-family.js';
import { changedLabels, NO_ARP_BUTTONS } from './yamaha-motif-labels.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { motifHost } from './yamaha-plg-board.js';

const bank = (lsb, label) => ({ msb: 63, lsb, label, object: 'voice', bank: lsb }), PRESETS = [0, 1, 2, 3, 4, 5].map((i) => bank(i, `Preset ${i + 1}`)), USERS = [8, 9, 10].map((i) => bank(i, `User ${i - 7}`));
const none = (...offsets) => Object.fromEntries(offsets.map((o) => [o, null]));
const OUTPUTS = [[0, 'L&R'], [8, 'outputs 1&2'], [9, 'outputs 3&4'], ...[1, 2, 3, 4].map((n, i) => [64 + i, `output ${n}`])];
const PHRASES = map.phrases.flatMap(([cat, names]) => names.map((n) => (cat === '--' ? n : `${cat}: ${n}`))).map((t, i) => [i, t]);
const FORMATS = {
  power: choice(['multi', 'voice (user 1)', 'voice (preset 1)', 'GM', 'performance']), knobs: choice([1, 2, 3, 4, 5].map((n) => `Row ${n}`)), assignMode: choice(['increment', 'direct']), audition: { options: () => PHRASES },
  output: { options: (min, max) => OUTPUTS.filter(([v]) => v <= max) }, partOutput: { options: () => [...OUTPUTS, [127, 'as the drum voice']] }, footswitch: { options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, ccText(min + i)]) },
};
const AUDITION = { 0: ['Phrase', 'Audition'], 2: ['Note shift', 'Audition'], 3: ['Velocity shift', 'Audition'] };
const def = motifDevice({
  id: 'yamaha-motif-es-rack', name: 'Motif ES Rack', model: [0x7f, 0], map: { ...map, formats: FORMATS }, objects: RACK_OBJECTS, anyMode: true, modes: { voice: 0, drum: 0, performance: 1, mixing: 3 }, offClears: true, drumOutput: true, arpTurnsOn: 0x16, wholeOnly: ['407000_34', '467000_34', '300000_34', '360000_34'],
  labels: changedLabels({
    400700: AUDITION, 460600: AUDITION, 407000: NO_ARP_BUTTONS, 300000: NO_ARP_BUTTONS, 467000: { ...NO_ARP_BUTTONS, ...none('38', '39', '3a', '3b', '3d', '4a') },
    360000: { ...NO_ARP_BUTTONS, ...none('35', '37', '38', '39', '3a', '3b', '3d', '47', '48', '49', '4a', '52', '53', '54', '55', '56', '5d') },
    '000000': {
      ...none('7', '8', '9', '11', '12', '13', '25', '2f'), c: ['Arpeggio button sends', 'Controllers'], '2c': ['Arpeggio button mode', 'Controllers'],
      f: ['Outputs 1&2 gain', 'Inputs and outputs'], 10: ['Outputs 3&4 gain', 'Inputs and outputs'],
    },
  }),
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x19, 6, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the Motif ES Rack live: voices with all four elements, drum voices with their 73 keys, performances, Multis and the system settings, all with their effects; changes the mode of the unit itself; reads all memories and stores the user ones. Checked with its own OS in an emulator, not on hardware. For a PLG100-XG board: Show all engines, under the name of the unit.',
  banks: [
    ...USERS, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 6 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 64 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 64, label: 'User performances', object: 'performance', bank: 0x40, part: false }, { msb: 63, lsb: 65, label: 'User Multis', object: 'mixing', bank: 0x41, part: false },
  ],
  performanceBank: 63 << 8 | 64, multiBank: 63 << 8 | 65,
  voices: [...USERS.map((p) => [p.bank, p.label, p.bank, 128, true]), ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [6, 'GM', 6, 128]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 64], [0x21, 'GM drums', 0x21, 1]],
  performances: [[0x40, 'User performances', 0x40, 128, true]], multis: [[0x41, 'User Multis', 0x41, 128, true]],
  unitSetup: [
    { name: 'DeviceNo.', value: 'all, or this editor\'s device number', where: 'UTILITY, MIDI page', need: 'everything this editor does.', required: true, more: 'off: the rack neither answers nor takes a change.' },
    { name: 'RcvBulkSw', value: 'on', where: 'UTILITY, MIDI page', need: 'sending whole sounds and storing.', required: true },
    { name: 'MIDI IN/OUT', value: 'MIDI, USB or mLAN: the connection in use', where: 'UTILITY, MIDI page', need: 'everything this editor does.', required: true },
    { name: 'BankSelSw and PgmChangeSw', value: 'on', where: 'UTILITY, MIDI page', when: 'for Play', need: 'Play in the voice and drum voice lists.' },
  ],
});

// the plug-in boards it can carry by its manual (docs/devices/yamaha-motif-es-rack.md)
const host = motifHost(def, 'Motif ES Rack', 2, 'DeviceNo.');
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'Motif ES Rack', host), 'Motif ES Rack', host), 'Motif ES Rack', host), 'Motif ES Rack', host), 'Motif ES Rack', host);
