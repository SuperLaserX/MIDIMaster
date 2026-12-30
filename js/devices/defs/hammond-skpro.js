// Hammond SK PRO and SKX PRO (one set of values for both): organ, piano, ensemble and mono synth sections under one combination, with
// external zones. From their own programs (ARM), whose message handlers were run in an emulator; docs/devices/hammond-arm.md.
import { armOrgan } from './hammond-arm.js';
import { EFFECTS } from './hammond-arm-params.js';
import { GROUPS, LISTS, CUSTOM } from './hammond-skpro-table.js';
import { volume, keys, FEET } from './hammond-arm-sets.js';
import { upTo } from './hammond-packets.js';

const VOLUME = volume(-92, 0.5, 193), wheel = (i) => (i < 12 ? String(i + 1) : i < 24 ? `F${i - 11}` : String(i - 11));
const sets = [
  { key: 'matrix', page: 'Matrix', icon: '▦', label: 'Volume of each key and drawbar', rowName: 'Drawbar', colName: 'Key', help: 'Drag over cells, click a drawbar name for its row or the top line for a key, then set the volume.',
    tables: [{ name: 'All parts', rows: [...FEET, 'Percussion second', 'Percussion third'], rowAt: upTo(11), cols: keys(61), colAt: upTo(61), kind: VOLUME, base: [0x20, 0, 0], row: 2, col: 1 }] },
  { key: 'leakage', page: 'Leakage', icon: '≋', label: 'Leakage from wheel to wheel', rowName: 'Wheel', colName: 'Leaking wheel', help: 'How much of a leaking wheel (across) is heard with a wheel (down).',
    tables: [{ name: 'All parts', rows: upTo(85).map(wheel), rowAt: upTo(85), cols: upTo(31).map((i) => wheel(72 + i)), colAt: upTo(31).map((i) => 72 + i), kind: VOLUME, base: [0x30, 0, 0], row: 1, col: 2 }] },
];

/** The page of a sampled section whose groups start at g. */
const voice = (key, title, icon, from, g) => ({
  key, title, icon, label: `${title} patch`, what: 'patch', from, size: 482, nameAt: 0, category: key === 'piano' ? 'piano' : 'none', note: `The ${title.toLowerCase()} section that plays now: changes are heard at once.`,
  groups: Array.from({ length: 13 }, (_, i) => g + i),
  tabs: [['voice', 'Voice', ['Category', 'Voice', 'ProChord']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']], ['effects', 'Overdrive & effects', ['Overdrive', 'Effect 1', 'Effect 2', 'Equalizer']], ...[1, 2, 3, 4].map((k) => [`c${k}`, `Component ${k}`, [`Component ${k}`]])],
  common: { parts: [1, 2, 3, 4].map((k) => g + 8 + k), drive: [`${g + 5}.0`, `${g + 5}.2`], fx1: [`${g + 6}.0`, `${g + 6}.1`], fx2: [`${g + 7}.0`, `${g + 7}.1`], tone: [`${g + 8}.0`, `${g + 8}.2`] },
});
const EMPTY = 'U1 to U3: a set that was never stored becomes F1', ROUND = 'With some oscillator types the unit rounds this to its own steps';
const part = (g) => ({ [`${g}.10`]: 1, [`${g}.0`]: 0 });
const component = (g) => ({ [`${g}.4`]: 127, [`${g}.3`]: 1, [`${g}.18`]: 127, [`${g}.42`]: 127, [`${g}.30`]: 127, [`${g}.34`]: 127, [`${g}.46`]: 127, [`${g}.43`]: 64, [`${g}.47`]: 64, [`${g}.69`]: 127, [`${g}.82`]: 64, [`${g}.56`]: 100 });

export default armOrgan({
  name: 'SK PRO / SKX PRO', family: 'hammond-skpro', model: 0x24, packets: { now: 23, manual: 23, system: 12 }, manualName: 'MANUAL button', manual: [[8, ' of the MANUAL button', 0]], nameLength: 16, sequence: 9,
  tables: { GROUPS, LISTS, CUSTOM, effects: EFFECTS.pro, readOnly: new Set(['95.0', '95.8', '95.9']), split: { 16: [[0, 3, 'Leslie'], [16, 16, 'Leslie']], 27: [[0, 3, 'Common'], [4, 9, 'LFO'], [10, 26, 'Oscillator'], [27, 35, 'Filter'], [36, 40, 'Amplifier'], [41, 49, 'Envelopes']] }, help: { '16.0': 'On: the sound goes past the Leslie', ...Object.fromEntries(['14.5', '14.6', '14.7', '14.8', '14.10', '22.2'].map((k) => [k, EMPTY])), '14.9': `Named neither in the manual nor on the display. ${EMPTY}`, '27.17': ROUND, '27.18': ROUND } },
  sets,
  ids: { device: '95.8', receive: '95.9', program: '95.3', regi: '95.4', midiIn: '95.0', individual: '95.2', rx: ['96.3', '96.4', '96.5'], tx: '96.0' },
  pages: [{
    key: 'patch', title: 'Combination', icon: '▦', label: 'Combination', what: 'combination', from: 0, size: 228, nameAt: 0, note: 'Which patches play in the sections, and where: changes are heard at once.',
    groups: [3, 4, 5, 6, 7, 8, 9, 2, 1, 10, 11, 12],
    tabs: [['organ', 'Organ', ['Organ upper', 'Organ lower', 'Organ pedal']], ['others', 'Piano, ensemble & synth', ['Piano', 'Ensemble', 'Synth']], ['keys', 'Keyboard & reverb', ['Internal zones', 'Portamento', 'Reverb']], ['zones', 'External zones', ['External zone 1', 'External zone 2', 'External zone 3']]],
  }, {
    key: 'organ', title: 'Organ', icon: '♫', label: 'Organ patch', what: 'patch', from: 228, size: 136, nameAt: 0, category: 'organ', note: 'The organ section that plays now: changes are heard at once.',
    groups: [23, 24, 25, 14, 22, 15, 16, 17, 18, 19, 20, 21],
    tabs: [['drawbars', 'Drawbars', ['Drawbars upper', 'Drawbars lower', 'Drawbars pedal', 'Organ', 'Pedal']], ['perc', 'Percussion', ['Percussion']], ['vibrato', 'Vibrato & Leslie', ['Animation', 'Leslie', 'Transformer']], ['effects', 'Overdrive & effects', ['Overdrive', 'Effect 1', 'Effect 2', 'Equalizer']]],
    common: { bars: 23, drive: ['18.0', '18.2'], fx1: ['19.0', '19.1'], fx2: ['20.0', '20.1'], leslie: ['16.0', '16.2'], vibrato: ['16.4'], tone: ['21.0', '21.2'] },
  }, {
    key: 'synth', title: 'Synth', icon: '∿', label: 'Synth patch', what: 'patch', from: 364, size: 110, nameAt: 0, note: 'The mono synth section that plays now: changes are heard at once.',
    groups: [27, 28, 29, 30, 31],
    tabs: [['osc', 'Oscillator & LFO', ['Common', 'Oscillator', 'LFO']], ['filter', 'Filter & envelopes', ['Filter', 'Amplifier', 'Envelopes']], ['effects', 'Overdrive & effects', ['Overdrive', 'Effect 1', 'Effect 2', 'Equalizer']]],
    common: { mono: 27, drive: ['28.0', '28.2'], fx1: ['29.0', '29.1'], fx2: ['30.0', '30.1'], tone: ['31.0', '31.2'] },
  }, voice('piano', 'Piano', '◆', 474, 32), voice('ensemble', 'Ensemble', '≋', 956, 45)],
  settingsGroups: [87, 88, 89, 90, 91, 93, 94, 95, 96],
  settingsTabs: [['tune', 'Tune & sound', ['Tune', 'Audio', 'Master equalizer']], ['pedals', 'Pedals & buttons', ['Expression', 'Damper', 'Foot switch', 'User button']], ['midi', 'MIDI', ['MIDI', 'MIDI channels']]],
  loads: { at: 622, items: ['Organ registration lower and pedal', 'Internal zones', 'External zones', 'Organ effects', 'Organ animation', 'Reverb', 'Organ drawbars', 'Organ percussion', 'Organ registration upper', 'Piano', 'Ensemble', 'Synth', 'Organ'], banks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Bank ${n}`) },
  slotLabel: 'Combinations', programs: [['Bundle', 0], ['User', 1], ['Factory', 2]].map(([label, bank]) => ({ page: 'patch', part: 0, bank, label, nameAt: 0 })),
  tag: (x, i) => `${'BUF'[x.bank]}${String(i + 1).padStart(3, '0')}`,
  kept: new Set(['94.7']),
  brings: new Set(['14.5', '14.6', '14.7', '14.8', '14.9', '14.10', '22.2', '27.17', '27.18', '2.1', '2.6', '3.0', '6.0', '7.0', '8.0', '19.1', '20.1', '29.1', '30.1', '38.1', '39.1', '51.1', '52.1', ...[41, 42, 43, 44, 54, 55, 56, 57].map((g) => `${g}.52`)]),
  start: {
    '87.0': 440, '96.0': 0, '96.1': 1, '96.2': 2, '96.3': 0, '96.4': 1, '96.5': 2, '95.0': 9, '95.1': 1, '95.2': 2, '95.3': 1, '95.4': 1, '95.8': 16, '95.9': 1,
    ...part(3), ...part(6), ...part(7), ...part(8), '3.3': 1, '3.7': 1, '4.3': 2, '5.3': 3, '2.1': 3, '2.2': 32, '2.3': 64, '2.4': 100, '2.6': 3, '2.7': 64, '2.8': 100, '9.5': 60, '9.7': 60, '15.4': 24, '15.5': 44, '15.6': 5, '15.7': 13, '15.8': 1, '16.0': 1, '16.6': 5, '16.8': 2, '16.9': 63, '16.10': 44,
    '27.16': 1, '27.17': 0, '27.21': 100, '27.22': 2, '27.23': 2, '27.27': 1, '27.29': 127, '27.44': 127, '27.48': 127, '27.6': 96, '33.3': 1, '46.3': 1, '33.5': 2, '33.6': 2, '46.5': 2, '46.6': 2,
    ...Object.assign({}, ...[41, 42, 43, 44, 54, 55, 56, 57].map(component)), '41.0': 1, '54.0': 1,
  },
  first: { '23.0': 8, '23.1': 8, '23.2': 8, '24.2': 8, '25.0': 6 },
  demo: [['Three Bars', { '23.0': 8, '23.1': 8, '23.2': 8, '24.2': 8, '25.0': 6 }], ['Full Organ', { ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`23.${i}`, 8])), '16.0': 0, '16.2': 1 }], ['Piano', { '6.3': 1, '3.3': 0, '41.81': 110 }], ['Mono Lead', { '8.3': 1, '3.3': 0, '27.1': 1, '27.3': 40, '27.29': 80, '27.30': 50 }], ['Pad', { '7.3': 1, '3.3': 0, '54.52': 11, '55.0': 1, '55.55': 8 }]],
  coverage: 'Edits what plays on an SK PRO or SKX PRO: combination, organ, synth, piano and ensemble patch, and the settings; sends the values of the custom cabinet, tone wheels, matrix, leakage, pipes and pedal drawbars. Storing is done with RECORD on the unit: it has no message for it. Checked with the message handlers of both programs in an emulator, not on hardware.',
  midiNotes: ['Bank 0 with program 1-100: bundle combinations; bank 1: user; bank 2: factory; program 128: the MANUAL button.', 'The drawbars also travel as controllers 12-20 (upper), 21-29 (lower), 33 and 35 (pedal).'],
});
