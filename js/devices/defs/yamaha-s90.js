// Yamaha S90, OS 1.04: voices, drum voices, performances, Multis, masters and the system settings, live over MIDI (docs/devices/yamaha-s90.md).
// It is older than the Motif ES: one model byte, other places for the common settings, a variation effect, no arpeggio buttons.
import * as MAP from './yamaha-s90-map.js';
import { motifDevice } from './yamaha-motif-device.js';
import { S90_OBJECTS } from './yamaha-motif-family.js';
import { choice, DESTINATIONS as ES_DESTINATIONS } from './yamaha-motif-show.js';
import { LABELS, changedLabels } from './yamaha-motif-labels.js';

const hx = (n) => n.toString(16), each = (list, f) => Object.assign({}, ...list.map(f));
// ------------------------------------------------------------------ value texts
const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], from = (n) => [...KEYS.slice(n), ...KEYS.slice(0, n)];
const TUNINGS = ['Equal temperament', ...KEYS.map((k) => `Pure major ${k}`), ...from(9).map((k) => `Pure minor ${k}`), 'Werckmeister', 'Kirnberger', 'Vallotti & Young', '1/4 shift', '1/4 tone', '1/8 tone', 'Indian'];
const EQ = ['low', 'low mid', 'mid', 'high mid', 'high'].map((b) => (w) => `EQ ${b} ${w}`);
/** What Assign A and B can move, by number (the unit leaves the others without a name). */
const MOVES = { 0: 'Off', 1: EQ[0]('gain'), 2: EQ[0]('frequency'), ...each([1, 2, 3], (b) => ({ [3 * b + 1]: EQ[b]('gain'), [3 * b + 2]: EQ[b]('frequency'), [3 * b + 3]: EQ[b]('Q') })), 13: EQ[4]('gain'), 14: EQ[4]('frequency'),
  19: 'Effect HPF', 20: 'Effect LPF', 23: 'Reverb: early / reverb balance', 25: 'Reverb: feedback level', 26: 'Reverb return', 27: 'Reverb pan', 28: 'Chorus: LFO speed', 29: 'Chorus: LFO depth', 30: 'Chorus: feedback level', 32: 'Chorus: EQ low frequency', 33: 'Chorus: EQ low gain', 34: 'Chorus: EQ high frequency', 35: 'Chorus: EQ high gain', 38: 'Chorus return', 39: 'Chorus pan', 40: 'Chorus to reverb', 41: 'Chorus control',
  42: 'Arpeggio type', 43: 'Arpeggio unit multiply', 44: 'Arpeggio velocity', 45: 'Arpeggio gate time', 46: 'Tempo', 47: 'Amp EG attack', 48: 'Amp EG decay', 49: 'Amp EG sustain', 50: 'Amp EG release', 51: 'Filter EG attack', 52: 'Filter EG decay' };
const FILTERS = ['LPF24D', 'LPF24A', 'LPF18', 'LPF18s', 'LPF12', 'LPF6', 'HPF24D', 'HPF12', 'BPF12D', 'BPF12s', 'BPF6', 'BPFw', 'BEF12', 'BEF6', 'Dual LPF', 'Dual HPF', 'Dual BPF', 'Dual BEF', 'LPF12 + HPF12', 'LPF12 + BPF6', 'HPF12 + BPF6', 'thru'];
const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) });
const OUTPUTS = [[0, 'L&R'], [8, 'assignable L&R'], [10, 'outputs 1&2'], [11, 'outputs 3&4'], [64, 'assignable L'], [65, 'assignable R'], [68, 'output 1'], [69, 'output 2'], [70, 'output 3'], [71, 'output 4']];
const channels = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const FORMATS = {
  output: list(OUTPUTS), partOutput: list([...OUTPUTS, [127, 'as the drum voice']]),
  sliders90: choice(['Pan', 'Tone', 'Assign', 'Master EQ', 'Volume']), zoneSliders90: choice(['Pan', 'Tone', 'Assign', 'Master EQ', 'Zone', 'Volume']), arpBank90: choice(['Preset 1', 'Preset 2', 'User']), tuning90: choice(TUNINGS), portaTime90: choice(['rate', 'time']),
  dest90: { options: (min, max) => DESTINATIONS.map((t, i) => [i, t]).filter(([v]) => v >= min && v <= max) }, assign90: list(Object.entries(MOVES).map(([v, t]) => [Number(v), t])), filter90: choice(FILTERS), power90: list([[0, 'Performance'], [1, 'Voice (user)'], [2, 'Voice (preset 1)'], [3, 'GM voice'], [5, 'Master']]),
  audioFrom90: choice(['analog', 'mLAN']), gain90: choice(['0 dB', '+6 dB', '+12 dB', '+18 dB']), device90: list([...channels, [16, 'all'], [127, 'off']]), plgPort90: choice(['off', '1', '2', '3']), masterMode: list([[0, 'Voice'], [1, 'Performance'], [3, 'Multi / sequence play']]),
  source: { options: () => ['Pitch bend', 'Mod wheel', null, 'Aftertouch', 'Foot controller 2', 'Footswitch', 'Foot controller 1', 'Breath', 'Assign 1', 'Assign 2'].map((t, i) => [i, t]).filter(([, t]) => t) },
  fxPart: list([...channels.map(([v, t]) => [v, `Part ${t}`]), [64, 'A/D input'], [96, 'Plug-in part 1'], [97, 'Plug-in part 2'], [98, 'Plug-in part 3'], [127, 'off']]), basic: { options: () => [...channels, [16, 'all (omni)'], [127, 'off']] },
};
/** As the Motif ES's, with 10 settings of insertion A; the depth of LFO box 3 came last. */
const fine = ES_DESTINATIONS.slice(36).filter((t) => t !== 'Common LFO depth 3' && t !== 'Filter resonance' && t !== 'HPF cutoff');
const DESTINATIONS = [...ES_DESTINATIONS.slice(0, 14), ...ES_DESTINATIONS.slice(20, 36), ...fine, 'Filter resonance', 'HPF cutoff', 'Common LFO depth 3'];

// ------------------------------------------------------------------ labels
const OFFSETS = { 39: ['Attack', 'Amplitude EG offset'], 27: ['Decay', 'Amplitude EG offset'], 28: ['Sustain', 'Amplitude EG offset'], '3a': ['Release', 'Amplitude EG offset'], 37: ['Cutoff', 'Filter offset'], 38: ['Resonance', 'Filter offset'], '2d': ['EG depth', 'Filter offset'], 29: ['EG attack', 'Filter offset'], '2a': ['EG decay', 'Filter offset'], '2b': ['EG release', 'Filter offset'] };
const COMMON = {
  13: ['Bank', 'Arpeggio'], 14: ['Type', 'Arpeggio'], 15: ['Switch', 'Arpeggio'], 16: ['Hold', 'Arpeggio'], 22: ['Tempo', 'Arpeggio'], '1c': ['Key mode', 'Arpeggio'], '1d': ['Velocity mode', 'Arpeggio'],
  18: ['Note limit low', 'Arpeggio limits'], 19: ['Note limit high', 'Arpeggio limits'], '1a': ['Velocity limit low', 'Arpeggio limits'], '1b': ['Velocity limit high', 'Arpeggio limits'],
  17: ['Unit multiply', 'Arpeggio play effects'], '1e': ['Velocity rate', 'Arpeggio play effects'], 20: ['Gate time rate', 'Arpeggio play effects'],
  24: ['Control slider function', 'Control sliders'], 25: ['Pan', 'Level'], 26: ['Chorus control', 'Control sliders'], '2e': ['Assign A', 'Control sliders'], '2f': ['Assign B', 'Control sliders'], 35: ['Assign 1', 'Control sliders'], 36: ['Assign 2', 'Control sliders'], ...OFFSETS,
  31: ['Low', 'Equalizer'], 32: ['Low mid', 'Equalizer'], 33: ['High mid', 'Equalizer'], 34: ['High', 'Equalizer'],
};
const SOUND = { c: ['Main category', 'Category'], d: ['Sub category', 'Category'] };
const PARTS = {
  ...COMMON, 11: ['Output switch', 'Arpeggio'], 12: ['Transmit channel', 'Arpeggio'], 42: ['Volume', 'Level'], 45: ['Reverb send', 'Level'], 46: ['Chorus send', 'Level'], 44: ['Portamento', 'Level'], 43: ['Portamento time', 'Level'],
  48: ['Assign 1', 'Controllers'], 49: ['Assign 2', 'Controllers'], '4a': ['Breath', 'Controllers'], '4b': ['Foot controller 2', 'Controllers'], '4c': ['Foot controller 1', 'Controllers'], '4d': ['Insertion effects of', 'Insertion effects'], '4f': ['Plug-in effect of', 'Insertion effects'],
  50: ['Mono / stereo', 'A/D input'], 51: ['Volume', 'A/D input'], 52: ['Pan', 'A/D input'], 53: ['Reverb send', 'A/D input'], 54: ['Chorus send', 'A/D input'], 55: ['Variation send', 'A/D input'], 56: ['Dry level', 'A/D input'], 57: ['Output', 'A/D input'],
};
const PART = { ...LABELS[310000], 14: ['Variation send', 'Output'], '2e': null, 30: null, 32: null, 34: null, 35: null, 36: null, 38: null };
/** An effect: its type, its settings (10 or 16), then what follows them. */
const effect = (name, n, ...rest) => ({ 0: [`${name} type`, name], ...each(Array.from({ length: n }, (_, i) => i), (i) => ({ [hx(2 + 2 * i)]: [`Parameter ${i + 1}`, name, { fx: i }] })), ...each(rest, (label, i) => ({ [hx(2 + 2 * n + i)]: [label, name] })) });
const REVERB = effect('Reverb', 10, 'Return', 'Pan'), CHORUS = effect('Chorus', 10, 'Return', 'Pan', 'To reverb'), VARIATION = effect('Variation', 16, 'Return', 'Pan', 'To reverb', 'To chorus'), INS_A = effect('Insertion A', 10);
const labels = {
  ...changedLabels({
    310000: PART, 370000: PART, 316000: PART, 376000: PART, 320000: { e: ['Slider controller', 'Sound'], f: null }, 330000: { 12: ['Control sliders', 'Memory'] },
    '000000': {
      '1b': null, 9: ['Local control', 'MIDI'], e: ['L&R gain', 'Inputs and outputs'], f: ['Assignable L gain', 'Inputs and outputs'], 10: ['Assignable R gain', 'Inputs and outputs'], 24: ['Audio input from', 'Inputs and outputs'], 25: ['A/D input', 'Inputs and outputs'], 20: null, '3b': null, 30: null, '2f': null,
      '1a': ['System effects', 'Effects on', { bits: [[0, 'Reverb'], [1, 'Chorus'], [2, 'Variation']] }], '1c': ['Insertion effects', 'Effects on', { bits: [[0, 'Insertion'], [1, 'Plug-in insertion']] }],
    },
  }),
  407000: { ...SOUND, ...COMMON }, 467000: { ...SOUND, ...COMMON }, 300000: { ...SOUND, ...PARTS }, 360000: PARTS, 300300: VARIATION, 360300: VARIATION,
  400100: REVERB, 460100: REVERB, 300100: REVERB, 360100: REVERB, 400200: CHORUS, 460200: CHORUS, 300200: CHORUS, 360200: CHORUS, 400300: INS_A, 460300: INS_A,
};

const PRESETS = [0, 1, 2].map((i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i, key: 63 << 8 | (i + 1) }));
// (key: a drum key counts the banks in another way: 0 GM, 1-3 the presets)
export default motifDevice({
  id: 'yamaha-s90', name: 'S90', model: [0x6b], objects: S90_OBJECTS, labels, modes: { voice: 0, drum: 0, performance: 1, mixing: 3, master: 4 }, keepEdits: true, offClears: true, oneMulti: true, mixMode: 'SeqPlay', knob: 'Slider', insertions: 0,
  map: { ...MAP, blocks: MAP.BLOCKS, formats: FORMATS, DESTINATIONS, SETTINGS: { rev: 10, cho: 10, insa: 10, insb: 16, var: 16 }, UNUSED: { 400600: [0xc, 0xf, 0x12], 430000: [4, 9], 490000: [5], 360000: [0x10] }, zoneKnobs: 4, widthType: 11, partsVolume: 0x42 },
  identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x4d, 4, 0, 0, 0, 0x7f, 0xf7],
  coverage: 'Edits the S90 live: voices with all four elements, drum voices with their 73 keys, performances, Multis, masters and the system settings, all with their effects; reads and stores the user memories, reads the presets while they play. Checked with its own OS in an emulator, not on hardware.',
  banks: [
    { msb: 63, lsb: 8, label: 'User', object: 'voice', bank: 8 }, ...PRESETS, { msb: 0, lsb: 0, label: 'GM', object: 'voice', bank: 4, key: 63 << 8 },
    { msb: 63, lsb: 40, label: 'User drums', object: 'drum', bank: 0x28, count: 16 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 48 }, { msb: 127, lsb: 0, label: 'GM drums', object: 'drum', bank: 0x21, count: 1 },
    { msb: 63, lsb: 64, label: 'User performances', object: 'performance', bank: 0x40, part: false },
  ],
  performanceBank: 63 << 8 | 64,
  // [bank, label, second header byte, how many, may be stored, first number, bank select of those it sends only while they play]
  voices: [[8, 'User', 8, 128, true], ...PRESETS.map((p) => [p.bank, p.label, null, 128, false, 0, [63, p.lsb]]), [4, 'GM', null, 128, false, 0, [0, 0]]],
  drums: [[0x28, 'User drums', 0x28, 16, true], [0x20, 'Preset drums', null, 48, false, 0, [63, 32]], [0x21, 'GM drums', null, 1, false, 0, [127, 0]]],
  performances: [[0x40, 'User performances', 0x40, 128, true]], masters: [[0x70, 'User masters', 0x70, 128, true]],
  moreBlocks: [['Remote control settings', [[1, 0, 0], ...Array.from({ length: 16 }, (_, i) => [2, i, 0])]]],
  unitSetup: [
    { name: 'DeviceNo.', value: 'all, or this editor\'s device number', where: 'UTILITY, F5 MIDI, SF1', need: 'everything this editor does.', required: true, more: 'off: the S90 neither answers nor takes a change.' },
    { name: 'RcvBulk', value: 'on', where: 'UTILITY, F5 MIDI, SF2', need: 'sending whole sounds and storing.', required: true },
    { name: 'MIDI IN/OUT', value: 'MIDI, USB or mLAN: the connection in use', where: 'UTILITY, F5 MIDI, SF4', need: 'everything this editor does.', required: true },
    { name: 'BankSel and PgmChange', value: 'on', where: 'UTILITY, F5 MIDI, SF2', when: 'for Play', need: 'Play in the voice and drum voice lists, and reading the presets.' },
    { name: 'BasicRcvCh', value: 'the channel of this editor', where: 'UTILITY, F5 MIDI, SF1', when: 'for Play', need: 'Play in the voice and drum voice lists, and reading the presets.' },
  ],
});
