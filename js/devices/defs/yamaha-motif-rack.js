// Yamaha MOTIF-RACK, OS 1.02: voices, drum voices, Multis and the system settings, live over MIDI (docs/devices/yamaha-motif-rack.md).
// The rack of the first Motif: the common settings lie as on the S90, the effects and parts as on the Motif ES Rack; it has no performances.
import * as MAP from './yamaha-motif-rack-map.js';
import { motifDevice } from './yamaha-motif-device.js';
import { OLD_RACK_OBJECTS } from './yamaha-motif-family.js';
import { choice } from './yamaha-motif-show.js';
import { S90_FORMATS, COMMON, OFFSETS, SOUND } from './yamaha-s90-common.js';
import { LABELS, changedLabels } from './yamaha-motif-labels.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { motifHost } from './yamaha-plg-board.js';

const each = (n, f) => Array.from({ length: n }, (_, i) => f(i)), list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) });
const OUTPUTS = [[0, 'L&R'], [8, 'outputs 1&2'], [9, 'outputs 3&4'], ...each(4, (i) => [64 + i, `output ${i + 1}`])];
const BANDS = ['low', 'low mid', 'mid', 'high mid', 'high'];
/** What Assign A and B can move, by number. */
const MOVES = ['Off', ...BANDS.flatMap((b) => ['gain', 'frequency', 'Q'].map((w) => `EQ ${b} ${w}`)), ...each(16, (i) => `Reverb setting ${i + 1}`), 'Reverb return', 'Reverb pan', ...each(16, (i) => `Chorus setting ${i + 1}`), 'Chorus return', 'Chorus pan', 'Chorus to reverb',
  'Arpeggio type', 'Arpeggio unit multiply', 'Arpeggio velocity', 'Arpeggio gate time', 'Tempo', 'Amp EG attack', 'Amp EG decay', 'Amp EG sustain', 'Amp EG release', 'Filter EG attack', 'Filter EG decay', 'Filter EG release', 'Filter EG depth', 'Filter cutoff', 'Filter resonance'];
const PHRASES = MAP.PHRASES.flatMap(([cat, names]) => names.map((n) => (cat === '--' ? n : `${cat}: ${n}`))).map((t, i) => [i, t]);
const FORMATS = {
  ...S90_FORMATS,
  output: list(OUTPUTS), partOutput: list([...OUTPUTS, [127, 'as the drum voice']]), assignRack: choice(MOVES), powerRack: choice(['Multi', 'Voice (user)', 'Voice (preset 1)', 'GM voice']), audition: { options: () => PHRASES },
  arpBank90: choice(['Preset 1', 'Preset 2']),
  arpChannel: choice([...each(16, (i) => String(i + 1)), 'keyboard transmit channel']), fxPart: list([...each(16, (i) => [i, `Part ${i + 1}`]), [96, 'Plug-in part 1'], [97, 'Plug-in part 2'], [127, 'off']]), port: choice(['MIDI', 'USB']),
};

const none = (...offsets) => Object.fromEntries(offsets.map((o) => [o, null])), AUDITION = { 0: ['Phrase', 'Audition'], 2: ['Note shift', 'Audition'] };
const RACK = { ...COMMON, ...none('24', '26'), '2e': ['Assign A', 'Knobs'], '2f': ['Assign B', 'Knobs'], 35: ['Assign 1', 'Knobs'], 36: ['Assign 2', 'Knobs'] };
const PART = { 14: null, 21: ['Switches 3', 'Receive', { bits: LABELS[370000][21][2].bits.filter(([, t]) => t !== 'Ribbon') }] }; // no ribbon on its pages
const labels = changedLabels({
  410000: { 1: null, 2: null, 12: null, '1c': null, '1d': null }, 410020: { 9: null, '1e': null }, 420000: { '1d': null }, 440040: { 7: null }, 400700: AUDITION, 460600: AUDITION,
  370000: PART, 376000: PART,
  '000000': {
    ...none('7', '8', '9', '11', '12', '13', '1b', '1e', '20', '25', '2f', '30', '3b'), b: ['Transmit channel', 'MIDI'], f: ['Outputs 1&2 gain', 'Inputs and outputs'], 10: ['Outputs 3&4 gain', 'Inputs and outputs'], 14: ['Receive GM / XG on', 'MIDI'],
    '1c': ['Insertion effects', 'Effects on'],
  },
});
Object.assign(labels, {
  407000: { ...SOUND, ...RACK }, 467000: { ...SOUND, ...RACK, ...none(...Object.keys(OFFSETS).filter((k) => !['39', '27', '37', '38'].includes(k))) },
  360000: {
    ...SOUND, ...RACK, ...none('25', ...Object.keys(OFFSETS)), 11: ['Output switch', 'Arpeggio'], 12: ['Transmit channel', 'Arpeggio'],
    48: ['Assign 1', 'Controllers'], 49: ['Assign 2', 'Controllers'], '4a': ['Breath', 'Controllers'], '4b': ['Foot controller 2', 'Controllers'], '4c': ['Foot controller 1', 'Controllers'],
    ...Object.fromEntries(each(4, (i) => [(0x4d + i).toString(16), [`Insertion slot ${i + 1}`, 'Insertion effects']])),
  },
});
for (const base of ['407000', '467000', '360000']) labels[base] = Object.fromEntries(Object.entries({ ...labels[base], d: null }).filter(([, v]) => v)); // (d: the sub category, which no page of the rack shows)

const voices = (lsb, label) => ({ msb: 63, lsb, label, object: 'voice', bank: lsb }), USERS = [8, 9].map((i) => voices(i, `User ${i - 7}`)), PRESETS = each(5, (i) => voices(i, `Preset ${i + 1}`));
const def = motifDevice({
  id: 'yamaha-motif-rack', name: 'MOTIF-RACK', model: [0x6f], objects: OLD_RACK_OBJECTS, labels, modes: { voice: 0, drum: 0, mixing: 3 }, anyMode: true, offClears: true, drumOutput: true, arpTurnsOn: 0x15, partSlots: [0x4d, 0x4e, 0x4f, 0x50], insertions: 0,
  map: { ...MAP, blocks: MAP.BLOCKS, formats: FORMATS, UNUSED: { 410000: [0x1c], 410020: [9], 420000: [3, 0x1d], 430000: [4, 9], 440040: [7], 490000: [5] }, widthType: 11, partsVolume: null },
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x58, 4, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the MOTIF-RACK live: voices with all four elements, drum voices with their 73 keys, Multis and the system settings, all with their effects; changes the mode of the unit itself; reads the user memories and the presets, and stores the user ones. Checked with its own OS in an emulator, not on hardware. For a PLG100-XG board: Show all engines, under the name of the unit.',
  banks: [
    ...USERS, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 6, key: 0 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 32 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 48 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
  ],
  // [bank, label, second header byte, how many, may be stored, first number, bank select of those it sends only while they play]
  voices: [...USERS.map((p) => [p.bank, p.label, p.bank, 128, true]), ...PRESETS.map((p) => [p.bank, p.label, p.bank, 128]), [6, 'GM', null, 128, false, 0, [0, 0]]],
  drums: [[0x28, 'User drums', 0x28, 32, true], [0x20, 'Preset drums', 0x20, 48], [0x21, 'GM drums', null, 1, false, 0, [127, 0]]],
  multis: [[0x41, 'User Multis', 0x41, 128, true]],
  moreBlocks: [['Plug-in system settings', [[0, 0x10, 0]]]],
  unitSetup: [
    { name: 'DeviceNo.', value: 'all, or this editor\'s device number', where: 'UTILITY, MIDI page', need: 'everything this editor does.', required: true, more: 'off: the rack neither answers nor takes a change.' },
    { name: 'RcvBulkSw', value: 'on', where: 'UTILITY, MIDI page', need: 'sending whole sounds and storing.', required: true, more: 'protect: the rack takes no whole sounds.' },
    { name: 'MIDI IN/OUT', value: 'MIDI or USB: the connection in use', where: 'UTILITY, MIDI page', need: 'everything this editor does.', required: true },
    { name: 'BankSelSw and PgmChangeSw', value: 'on', where: 'UTILITY, MIDI page', when: 'for Play', need: 'Play in the voice and drum voice lists, and reading the GM sounds.' },
    { name: 'BasicRcvCh', value: 'the channel of this editor', where: 'UTILITY, MIDI page', when: 'for Play', need: 'Play in the voice and drum voice lists, and reading the GM sounds.' },
  ],
});

// the plug-in boards it can carry by its manual (docs/devices/yamaha-motif-rack.md)
const host = motifHost(def, 'MOTIF-RACK', 2, 'DeviceNo.');
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'MOTIF-RACK', host), 'MOTIF-RACK', host), 'MOTIF-RACK', host), 'MOTIF-RACK', host), 'MOTIF-RACK', host);
