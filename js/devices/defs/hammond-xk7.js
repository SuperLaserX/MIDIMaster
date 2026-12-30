// Hammond XK-7 and XK-7D: organ with drawbars, tone wheel, transistor and pipe sounds for two manuals and pedal, percussion, vibrato and
// chorus, Leslie simulation, preamplifier, two effects, delay and reverb, six external zones; a patch for the upper part and one for the
// lower part and pedal. From its own programs (ARM), whose message handlers were run in an emulator; docs/devices/hammond-arm.md.
import { armOrgan } from './hammond-arm.js';
import { EFFECTS } from './hammond-arm-params.js';
import { GROUPS, LISTS, CUSTOM } from './hammond-xk7-table.js';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A'];
export default armOrgan({
  name: 'XK-7', family: 'hammond-xk7', model: 0x26, packets: { now: 6, manual: 11, system: 13 }, manualName: 'keys A and B', manual: [[8, ' of key A', 0], [8, ' of key B', 344]], nameLength: 16, sequence: 2,
  tables: { GROUPS, LISTS, CUSTOM, wide: true, effects: EFFECTS.xk7, readOnly: new Set(['43.0', '43.10', '43.11']), split: { 6: [[8, 14, 'Leslie']] }, help: { '6.8': 'On: the sound goes past the Leslie' } },
  ids: { device: '43.11', receive: '43.10', program: '43.4', regi: '43.5', midiIn: '43.0', individual: '43.3', rx: ['44.3', '44.4', '44.5'], tx: '44.0' },
  pages: [{
    key: 'patch', title: 'Upper patch', icon: '♫', label: 'Upper patch', what: 'patch', from: 0, size: 216, nameAt: 0, category: 'organ', note: 'The upper part that plays now: changes are heard at once.',
    groups: [4, 3, 5, 6, 8, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    tabs: [
      ['drawbars', 'Drawbars', ['Drawbars upper', 'Upper drawbar voice']], ['perc', 'Percussion', ['Percussion']], ['vibrato', 'Vibrato & Leslie', ['Animation', 'Leslie']], ['effects', 'Preamp & effects', ['Preamplifier', 'Effect 1', 'Effect 2']],
      ['eq', 'Equalizer, delay & reverb', ['Equalizer', 'Delay and reverb']], ['keys', 'Keyboard & controls', ['Upper split', 'Upper controls', 'Assignable']], ['zones', 'External zones', ['External zone upper 1', 'External zone upper 2', 'External zone upper 3']],
    ],
    common: { bars: 4, drive: ['8.0', '8.1'], fx1: ['7.0', '7.2'], fx2: ['9.0', '9.1', 4], leslie: ['6.8', '6.10'], vibrato: ['6.0'], reverb: ['11.0', '11.7', '11.8', '11.9', '11.1'], tone: ['10.3', '10.5'] },
  }, {
    key: 'lower', title: 'Lower patch', icon: '♬', label: 'Lower and pedal patch', what: 'patch', from: 216, size: 128, nameAt: 0, category: 'organ', named: true, note: 'The lower part and the pedal that play now: changes are heard at once.',
    groups: [20, 27, 19, 26, 21, 22, 28, 23, 29, 24, 25, 30],
    tabs: [
      ['drawbars', 'Drawbars', ['Drawbars lower', 'Drawbars pedal', 'Lower drawbar voice', 'Pedal drawbar voice', 'Lower animation']], ['keys', 'Keyboard & controls', ['Lower and pedal to lower', 'Lower to pedal', 'Lower controls', 'Pedal controls']],
      ['zones', 'External zones', ['External zone lower 1', 'External zone lower 2', 'External zone pedal']],
    ],
    common: { bars: 20 },
  }],
  settingsGroups: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44],
  settingsTabs: [['tune', 'Tune & sound', ['Tune', 'Audio', 'Master equalizer', 'Keyboard']], ['pedals', 'Pedals & panel', ['Expression', 'Damper', 'Foot switches', 'Octave and transpose', 'Knobs and drawbars', 'Display', 'Patch load', 'Favorites']], ['midi', 'MIDI', ['MIDI', 'MIDI channels']]],
  loads: { at: 260, items: ['Registration', 'Drawbars', 'Percussion', 'Animation', 'Effects and equalizer', 'Delay and reverb', 'Control', 'Assign', 'Internal zones', 'External zones', 'Pedal to lower'], banks: KEYS.map((k) => `Key ${k}`) },
  slotLabel: 'Patches', programs: [['patch', 0, 0, 0], ['patch', 0, 1, 0], ['lower', 1, 0, 216], ['lower', 1, 1, 216]].map(([page, part, bank, nameAt]) => ({ page, part, bank, nameAt, label: bank ? 'Factory' : 'User', range: part ? [216, 384] : [0, 216] })),
  tag: (x, i) => `${x.bank ? 'F' : 'U'}${String(i).padStart(2, '0')}`,
  brings: new Set(['7.2', '9.1', '11.7']),
  start: { '31.0': 440, '44.0': 0, '44.1': 1, '44.2': 2, '44.3': 0, '44.4': 1, '44.5': 2, '43.0': 2, '43.1': 64, '43.2': 1, '43.3': 2, '43.4': 1, '43.5': 1, '43.11': 16, '43.10': 1, '5.4': 44, '5.5': 24, '5.6': 13, '5.7': 5, '5.9': 1, '6.1': 5, '6.2': 2, '6.3': 63, '6.4': 44, '6.8': 1, '6.12': 64, '6.13': 64, '6.17': 113, '7.1': 2, '11.1': 1, '11.7': 3, '11.8': 32, '11.9': 64, '11.10': 100, '11.11': 100, '14.2': 60, '23.4': 60, '3.3': 100, '3.5': 32, '3.6': 32, '8.2': 64 },
  first: { '4.0': 8, '4.1': 8, '4.2': 8, '20.2': 8, '27.0': 6 },
  demo: [['Three Bars', { '4.0': 8, '4.1': 8, '4.2': 8, '20.2': 8, '27.0': 6 }], ['Full Organ', { ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`4.${i}`, 8])), '6.8': 0, '6.10': 1, '20.2': 6, '20.3': 6 }], ['Soft Perc.', { '4.0': 8, '4.2': 8, '5.0': 1, '5.3': 1, '6.0': 1, '20.0': 4 }], ['Dirty', { '4.0': 8, '4.3': 6, '8.0': 1, '8.1': 80, '6.8': 0, '27.1': 8 }]],
  coverage: 'Edits what plays: the upper patch, the lower and pedal patch, and the settings; sends values of the custom cabinet, tone wheels, pipes and pedal drawbars. Storing is done with RECORD on the unit: it has no message for it. Checked with the message handlers of its own program in an emulator, not on hardware.',
  midiNotes: ['Bank 0 with program 1-100: user patches; bank 1: factory patches. The upper channel selects the upper patch, the lower channel the lower patch.', 'The drawbars also travel as controllers 12-20 (upper), 21-29 (lower), 33 and 35 (pedal).'],
});
