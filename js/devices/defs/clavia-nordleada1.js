// Clavia Nord Lead A1 and A1R (2014, OS 1.36): programs and performances. The editor is shared with the Nord Lead 4
// (clavia-nordlead4-editor.js); tables: clavia-nordleada1-data.js; evidence and hand-over: docs/devices/clavia-nordleada1.md.
import { D } from './clavia-nordleada1-data.js';
import { SLOTS, programParams, perfParams, PROGRAM_LAYOUT, PROGRAM_INFO } from './clavia-nordleada1-params.js';
import * as translate from './clavia-nordleada1-translate.js';
import { nordEditor } from './clavia-nordlead4-editor.js';
import { nordSimulator } from './clavia-nordlead4-sim.js';

const TABS = [['sound', 'Sound'], ['mod', 'LFO, Envelope, Arpeggio'], ['fx', 'Effects'], ['morph', 'Morph']];
const SHARED = { banks: 8, perfBanks: 4, count: 50 };

export default nordEditor({
  D, model: 'Nord Lead A1', ...SHARED, perfPlace: (b, i) => `${'ABCD'[b]}.${String(i + 1).padStart(2, ' ')}`,
  programs: { params: programParams(), layout: PROGRAM_LAYOUT, info: PROGRAM_INFO, sections: TABS.map(([key, label]) => ({ key, label })) },
  performance: {
    params: perfParams(), layout: [{ group: 'Slots' }, { group: 'Keyboard' }, { group: 'Master Clock' }, { group: 'Slot' }, ...PROGRAM_LAYOUT],
    sections: [{ key: 'common', label: 'Common' }, ...SLOTS.map((l) => ({ key: `slot${l}`, label: `Slot ${l}` })), ...SLOTS.flatMap((l) => TABS.map(([key, label]) => ({ key: `${key}${l}`, label: `${l} ${label}` })))],
  },
  fileKinds: { program: 'nlas', performance: 'nlap' },
  perfCC: { 0: 119, 1: 115, 5: 58 }, translate, protectAt: 'Shift + Slot A, item 1',
  simulate: nordSimulator({
    D, ...SHARED,
    demo: (d, n) => { d[15] = (n * 5) % 47; d[14] = (n * 17) % 103; d[18] = (n * 29) % 128; d[26] = n % 6; d[28] = 45 + (n * 13) % 83; d[29] = (n * 7) % 90; d[32] = (n * 11) % 100; d[22] = (n * 3) % 60; d[24] = 20 + (n * 3) % 70; d[4] = n % 5; d[47] = n & 1; d[48] = n % 6; d[60] = (n >> 1) & 1; d[61] = n % 5; d[D.morphAt(28, 0)] = (n * 9) % 60; },
  }),
  unitSetup: [
    { name: 'Global MIDI Channel', value: 'as on this page', where: 'Shift + Slot B, item G', need: 'live edits.', more: 'Factory setting: 1.' },
    { name: 'CC Mode', value: 'Sr', where: 'Shift + Slot B, item 2', need: 'live edits.', more: 'Off, a change made here is not heard until you use Send to the slot.' },
    { name: 'Memory Protect', value: 'Off', where: 'Shift + Slot A, item 1', need: 'storing.', more: 'It is on from the factory.' },
    { name: 'Performance Mode', value: 'On', where: 'Perf Mode button', need: 'work on performances.', more: 'In Program Mode it works too, only slower.' },
  ],
  coverage: 'Edits the programs and performances of the Nord Lead A1 and A1R: every value with the unit\'s own lists and texts, both morphs, live in slots A-D. Reads and stores all eight program banks and four performance banks. The System, MIDI and Sound menus are set on the unit: it does not send them.',
});
