// Hammond XK-1c: single keyboard organ with drawbars, vibrato and chorus, Leslie simulation, overdrive, effects and pipes;
// 64 user and 64 preset patches, 8 user cabinets, 15 sets of custom tone wheels. From its own program 1.012 (SH-2A), run in
// an emulator (tools/hammond/sh7205_board.mjs); docs/devices/hammond-xk1c.md. The last packet of its whole memory is never sent.
import { organ } from './hammond-organ.js';
import { M } from './hammond-xk1c-memory.js';
import { P } from './hammond-xk1c-params.js';
import { T } from './hammond-xk1c-translate.js';
import { organSim } from './hammond-organ-sim.js';

export default organ({
  M, P, T, simulate: () => organSim({ M, P, T, model: 0x20, patchOf: (bank, program) => (bank === 1 ? 100 : 0) + program }), name: 'XK-1c', readSeconds: 15, storeTime: 'up to a minute', programOf: (n) => [n >= 100 ? 1 : 0, n % 100], slotNote: 'Named by the bank and number buttons. ',
  pipesNote: 'A change stays in the unit and is heard after it was switched off and on.',
  lastLine: 'The last packet is left out: the XK-1c would write leftover data over its settings.', lastWord: 'last packet of the whole memory (the XK-1c would write leftover data over its settings)',
  midiInNeed: 'Play, Edit and the drawbars.', dumpNeed: 'storing, tone wheels, pipes, and sending a whole patch.', midiPage: 'MENU, MIDI, page MAST', channelPage: 'MENU, MIDI', dumpPage: 'MENU, MIDI, page ALL DUMP',
  coverage: 'Edits everything in an XK-1c: patches with their external zones, Leslie cabinets, custom tone wheels, pipes and settings. Stores patches, cabinets and wheel sets into their places. Checked with its own OS 1.012 in an emulator, not on hardware.',
  midiNotes: [
    'Notes play the upper, lower and pedal parts, each on its own channel. MIDI IN on page MAST sets how the unit takes them.',
    'Program changes 1-64 select the user patches, 65-100 the presets P1-1 to P5-4. After controller 0 with 1, program changes 1-28 select P5-5 to P8-8.',
    'Drawbars: controllers 12-20 upper, 21-29 lower, 33 and 35 pedal, in steps of 16, on the upper channel.',
  ],
});
