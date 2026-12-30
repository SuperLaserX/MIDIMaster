// Hammond XK-4: organ with drawbars, tone wheel, transistor and pipe sounds, percussion, vibrato and chorus, Leslie simulation, overdrive,
// two effects, equalizer and reverb, three external zones; 100 user and 100 factory patches. From its own programs (ARM), whose message
// handlers were run in an emulator; docs/devices/hammond-arm.md.
import { armOrgan } from './hammond-arm.js';
import { EFFECTS } from './hammond-arm-params.js';
import { GROUPS, LISTS, CUSTOM } from './hammond-xk4-table.js';
import { matrixPage, volume, PARTS } from './hammond-arm-sets.js';
import { upTo } from './hammond-packets.js';

const VOLUME = volume(-60, 0.1, 641), wheels = upTo(96).map((i) => (i < 12 ? `F${i + 1}` : String(i + 1)));
const sets = [
  matrixPage(VOLUME, (p) => ({ base: [0x20 + p, 0, 0], row: 2, col: 1 }), 60),
  { key: 'leakage', page: 'Leakage', icon: '≋', label: 'Leakage from wheel to wheel', rowName: 'Wheel', colName: 'Leaking wheel', help: 'How much of a leaking wheel (across) is heard with a wheel (down).',
    tables: PARTS.map((name, p) => ({ name, rows: wheels, rowAt: upTo(96), cols: wheels, colAt: upTo(96), kind: VOLUME, base: [0x30 + p, 0, 0], row: 1, col: 2, skip: (r, c) => r === c })) },
];

export default armOrgan({
  name: 'XK-4', family: 'hammond-xk4', model: 0x25, packets: { now: 5, manual: 5, system: 10 }, manualName: 'MANUAL button', manual: [[8, ' of the MANUAL button', 0]], nameLength: 16, sequence: 5,
  tables: {
    GROUPS, LISTS, CUSTOM, effects: EFFECTS.xk4, readOnly: new Set(['61.0', '61.8', '61.9']),
    split: { 7: [[0x17, 0x1d, 'Assigned controls'], [0x1e, 0x26, 'Key ranges'], [0x28, 0x2a, 'Octaves']] },
    help: { '7.13': 'More drawbars at once: each a little softer, as on an old organ', '7.6': 'The place of the volume control: before or after the overdrive', '9.0': 'On: the sound goes past the Leslie', '29.4': '' },
  },
  sets,
  ids: { device: '61.8', receive: '61.9', program: '61.3', regi: '61.4', midiIn: '61.0', individual: '61.2', rx: ['62.3', '62.4', '62.5'], tx: '62.0' },
  pages: [{
    key: 'patch', title: 'Patch', icon: '♫', label: 'Patch', what: 'patch', from: 0, size: 320, nameAt: 0, category: 'organ', note: 'What plays now: changes are heard at once.',
    groups: [16, 17, 18, 7, 15, 8, 9, 10, 11, 12, 13, 14, 2, 3, 4, 5, 6],
    tabs: [
      ['drawbars', 'Drawbars', ['Drawbars upper', 'Drawbars lower', 'Drawbars pedal', 'Organ', 'Pedal']], ['perc', 'Percussion', ['Percussion']], ['vibrato', 'Vibrato & Leslie', ['Animation', 'Transformer']],
      ['effects', 'Overdrive & effects', ['Overdrive', 'Effect 1', 'Effect 2']], ['eq', 'Equalizer & reverb', ['Equalizer', 'Reverb']], ['keys', 'Keyboard & controls', ['Internal zones', 'Key ranges', 'Octaves', 'Assigned controls']],
      ['zones', 'External zones', ['External zone 1', 'External zone 2', 'External zone 3']],
    ],
    common: { bars: 16, drive: ['11.0', '11.2'], fx1: ['12.0', '12.1'], fx2: ['13.0', '13.1'], leslie: ['9.0', '9.2'], vibrato: ['9.4'], reverb: ['2.0', '2.1', '2.2', '2.3'], tone: ['14.0', '14.2'] },
  }],
  settingsGroups: [53, 54, 55, 56, 57, 59, 60, 61, 62],
  settingsTabs: [['tune', 'Tune & sound', ['Tune', 'Audio', 'Master equalizer']], ['pedals', 'Pedals & buttons', ['Expression', 'Damper', 'Foot switch', 'User button']], ['midi', 'MIDI', ['MIDI', 'MIDI channels']]],
  loads: { at: 556, items: ['Registration lower and pedal', 'Internal zones', 'External zones', 'Organ effects', 'Animation', 'Reverb', 'Drawbars', 'Percussion', 'Registration upper', 'Control', 'Assign'], banks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Bank ${n}`) },
  slotLabel: 'Patches', programs: [{ page: 'patch', part: 0, bank: 0, label: 'User', nameAt: 0 }, { page: 'patch', part: 0, bank: 1, label: 'Factory', nameAt: 0 }],
  tag: (x, i) => `${x.bank ? 'F' : 'U'}${Math.floor(i / 10) + 1}-${(i % 10) + 1}`,
  brings: new Set(['2.1', '12.1', '13.1']),
  start: { '53.0': 440, '62.0': 0, '62.1': 1, '62.2': 2, '62.3': 0, '62.4': 1, '62.5': 2, '61.0': 5, '61.1': 1, '61.2': 2, '61.3': 1, '61.4': 1, '61.8': 16, '61.9': 1, '8.4': 24, '8.5': 44, '8.6': 5, '8.7': 13, '8.8': 1, '9.0': 1, '9.6': 5, '9.8': 2, '9.9': 63, '9.10': 44, '2.1': 3, '2.2': 32, '2.3': 64, '2.4': 100, '3.5': 60, '3.7': 60, '15.0': 0, '7.1': 32, '7.2': 32, '4.2': 0 },
  first: { '16.0': 8, '16.1': 8, '16.2': 8, '17.2': 8, '18.0': 6 },
  demo: [['Three Bars', { '16.0': 8, '16.1': 8, '16.2': 8, '17.2': 8, '18.0': 6 }], ['Full Organ', { ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`16.${i}`, 8])), '9.0': 0, '9.2': 1 }], ['Soft Perc.', { '16.0': 8, '16.1': 6, '16.2': 8, '8.0': 1, '8.3': 1, '9.4': 1 }], ['Dirty', { '16.0': 8, '16.2': 8, '16.3': 5, '11.0': 1, '11.2': 80, '9.0': 0 }], ['Flutes', { '16.2': 8, '16.3': 6, '16.8': 3, '2.0': 1 }]],
  coverage: 'Edits what plays: patch with drawbars, percussion, vibrato, Leslie, overdrive, effects, equalizer, reverb and external zones, and the settings; sends the values of the custom cabinet, tone wheels, matrix, leakage and pipes. Storing is done with RECORD on the unit: it has no message for it. Checked with the message handlers of its own program in an emulator, not on hardware.',
  midiNotes: ['Bank 0 with program 1-100: user patches; bank 1: factory patches; program 128: the MANUAL button.', 'The drawbars also travel as controllers 12-20 (upper), 21-29 (lower), 33 and 35 (pedal).'],
});
