// What the pages of the Hammond SK1 / SK2 and of the SKX have in common (docs/devices/hammond-sk.md).
import { organ } from './hammond-organ.js';
import { organSim } from './hammond-organ-sim.js';

export const skOrgan = ({ M, P, T, model, coverage, ...more }) => organ({
  M, P, T, coverage, readSeconds: 25, storeTime: 'up to two minutes', slotNote: '',
  simulate: () => organSim({ M, P, T, model, patchOf: (bank, program) => (bank < 2 && program < 100 ? 100 * bank + program : null) }),
  programOf: (n) => [Math.floor(n / 100), n % 100],
  midiPage: 'MENU, MIDI, page MASTER', channelPage: 'MENU, MIDI', dumpPage: 'MENU, MIDI, page ALL DUMP',
  midiInNeed: 'Play, Edit, the cabinet and some other values.',
  midiNotes: [
    'Notes play the upper, lower and pedal parts, each on its own channel. MIDI IN on page MASTER sets how the unit takes them.',
    'Program changes 1-100 on the upper channel select the user patches; after controller 0 with 1, the preset patches.',
    'Drawbars: controllers 12-20 upper, 21-29 lower, 33 and 35 pedal, in steps of 16, on the upper channel.',
  ],
  ...more,
});
