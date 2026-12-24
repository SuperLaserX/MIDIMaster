// Korg DS-8 (1986): eight voices of FM (Yamaha YM2164) with analog-style settings, a digital multi effect, 100 programs and
// 10 combinations. The editor is korg-ds8-def.js.
import { ds8Device } from './korg-ds8-def.js';
import { toDs8 } from './korg-707-params.js';

export default ds8Device({ id: 'korg-ds8', name: 'DS-8', model: 0x13, leave: [0], sliders: true, hangs: true,
  where: { exclusive: { name: 'EXCLUSIVE', where: 'FUNCTION 8' }, channel: { name: 'MIDI CHANNEL', where: 'FUNCTION 7' }, protect: { name: 'MEMORY PROTECT INT', where: 'FUNCTION 4' }, program: { name: 'PROG', where: 'FUNCTION 8' } },
  sim: { enter: (from, to) => ((from === 4 && to === 1) || (from === 3 && to) ? from : to), keyboardIn: [0, 1, 2, 3] },
  sister: { family: 'korg-707', name: '707', lost: ['Octave', 'the wheel\'s MG intensities'], from: toDs8 },
  coverage: 'For the system 870214.' });
