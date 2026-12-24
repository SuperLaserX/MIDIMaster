// Korg 707 (1987): the DS-8's eight voices of FM (Yamaha YM2164) in a keyboard to wear, 100 programs and 10 combinations, no
// effects. The editor is korg-ds8-def.js; korg-707-params.js has what differs.
import { ds8Device } from './korg-ds8-def.js';
import * as P from './korg-707-params.js';

export default ds8Device({
  id: 'korg-707', name: '707', model: 0x1a, P,
  leave: [2, 0], // Function mode ignores a direct way to Program mode; Combi Parameter mode is reached from every mode and left for every one
  where: { exclusive: { name: 'MIDI EXC', where: 'FUNCTION 7' }, channel: { name: 'MIDI Ch', where: 'FUNCTION 6' }, protect: { name: 'MEMORY PROTECT INT', where: 'FUNCTION 5' }, program: { name: 'MIDI PRG', where: 'FUNCTION 7' } },
  sim: { enter: (from, to) => (from === 3 ? (to === 2 ? 2 : to === 3 ? 0 : 3) : from === 4 && to === 1 ? 4 : to), keyboardIn: [0] },
  sister: { family: 'korg-ds8', name: 'DS-8', lost: ['the multi effect'], from: P.fromDs8 },
  controllers: 'Notes with velocity, pitch bend, aftertouch (channel pressure); controllers 1 (modulation), 7 volume, 64 damper, 65 portamento, 122 local, 123 all notes off, 124 to 127 modes.',
  coverage: 'For the system 870904.',
});
