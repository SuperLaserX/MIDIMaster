// Clavia Nord Lead 4 and 4R (2013, OS 1.32): programs and performances. The editor is shared with the Nord Lead A1
// (clavia-nordlead4-editor.js); tables: clavia-nordlead4-data.js; evidence and hand-over: docs/devices/clavia-nordlead4.md.
import { D, setChord } from './clavia-nordlead4-data.js';
import { SLOTS, programParams, perfParams, PROGRAM_LAYOUT, PROGRAM_INFO, mergeImpulses, clearImpulse, shownImpulse } from './clavia-nordlead4-params.js';
import * as translate from './clavia-nordlead4-translate.js';
import { nordEditor } from './clavia-nordlead4-editor.js';
import { nordSimulator } from './clavia-nordlead4-sim.js';

const TABS = [['sound', 'Sound'], ['mod', 'LFO, Envelope, Arpeggio'], ['fx', 'Effects'], ['morph', 'Morph'], ['impulse', 'Impulse Morphs']];
const SHARED = { banks: 4, perfBanks: 2, count: 99, perfCount: 50 };

export default nordEditor({
  D, model: 'Nord Lead 4', ...SHARED, perfPlace: (b, i) => `${'Ab'[b]}.${String(i + 1).padStart(2, ' ')}`,
  programs: {
    params: programParams(), layout: PROGRAM_LAYOUT, info: PROGRAM_INFO, sections: TABS.map(([key, label]) => ({ key, label })),
    edits: [
      { label: 'Merge impulses', title: 'Fill impulses 4 to 7 from 1, 2 and 3, as the unit\'s Sound menu does. A setting that two of them use is left out', ask: 'Replace impulses 4 to 7 with mixes of impulses 1, 2 and 3?', change: mergeImpulses },
      { label: 'Clear impulse', title: 'Empty the impulse chosen on the Impulse Morphs tab', ask: () => `Clear impulse ${shownImpulse()}?`, change: (d) => clearImpulse(d, shownImpulse()) },
    ],
  },
  performance: {
    params: perfParams(), layout: [{ group: 'Slots' }, { group: 'Keyboard' }, { group: 'Master Clock' }, { group: 'Slot' }, ...PROGRAM_LAYOUT],
    sections: [{ key: 'common', label: 'Common' }, ...SLOTS.map((l) => ({ key: `slot${l}`, label: `Slot ${l}` })), ...SLOTS.flatMap((l) => TABS.map(([key, label]) => ({ key: `${key}${l}`, label: `${l} ${label}` })))],
  },
  fileKinds: { program: 'nl4s', performance: 'nl4p' },
  perfCC: { 0: 119, 1: 115, 5: 58 }, translate, protectAt: 'Shift + Slot A, item 1',
  simulate: nordSimulator({
    D, ...SHARED,
    demo: (d, n) => {
      d[26] = n % 7; d[28] = (n * 11) % 97; d[30] = (n * 3) % 7; d[31] = 60 + [0, 0, 12, 7, -12][n % 5]; d[32] = 60 + (n * 7) % 12; d[33] = n % 6; d[34] = (n * 19) % 90; d[35] = 30 + (n * 13) % 70;
      d[45] = n % 7; d[50] = 45 + (n * 13) % 83; d[51] = (n * 7) % 90; d[52] = 60 + (n * 11) % 60; d[36] = (n * 3) % 40; d[37] = 30 + (n * 9) % 90; d[38] = (n * 17) % 128; d[39] = 20 + (n * 3) % 70;
      d[4] = n % 6; d[12] = (n * 5) % 6; d[8] = 30 + (n * 7) % 70; d[9] = 60 + (n * 5) % 40; d[D.nS + 8] = n & 1; d[D.nS + 9] = n % 6; d[D.nS] = (n >> 1) & 1; d[D.nS + 11] = (n >> 2) & 1; d[D.nS + 4] = 40;
      d[D.morphAt(50, 0)] = (n * 9) % 60; d[D.morphAt(50, 2)] = 1 + (n * 37) % 128; d[D.morphAt(0, 3)] = 4; d[D.morphAt(26, 4)] = 1 + (n % 5);
      if (n % 4 === 3) { d[55] = 1; setChord(d, [7, 12]); }
    },
  }),
  unitSetup: [
    { name: 'Global MIDI Channel', value: 'as on this page', where: 'Shift + Slot B, item G', need: 'live edits.', more: 'Factory setting: 1.' },
    { name: 'MIDI Interface', value: 'U for USB, P for the MIDI sockets', where: 'Shift + Slot B, item 1', need: 'any contact: the unit listens to one of them only.', more: 'Factory setting: U.' },
    { name: 'CC Mode', value: 'Sr', where: 'Shift + Slot B, item 3', need: 'live edits.', more: 'Off, a change made here is not heard until you use Send to the slot.' },
    { name: 'Memory Protect', value: 'Off', where: 'Shift + Slot A, item 1', need: 'storing.', more: 'It is on from the factory.' },
  ],
  coverage: 'Edits the programs and performances of the Nord Lead 4 and 4R: every value with the unit\'s own lists and texts, the wheel and velocity morphs, all seven Impulse Morphs and Chord Memory, live in slots A-D. Reads and stores all four program banks and both performance banks. The System, MIDI and Sound menus are set on the unit: it does not send them.',
});
