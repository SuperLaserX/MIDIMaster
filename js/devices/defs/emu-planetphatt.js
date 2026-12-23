// E-mu Planet Phatt. The family module does the work
// (emu-proteus-common.js; docs/devices/emu-orbit.md).
import { proteusDevice } from './emu-proteus-common.js';
import * as FW from './emu-planetphatt-fw.js';
import { layoutFor } from './emu-proteus-params.js';

export default proteusDevice({
  id: 'emu-planetphatt', name: 'Planet Phatt', second: true, beats: true, product: 0x0a, number: 3, version: '101', words: 136, chorus: 15,
  lists: FW, names: FW.INSTRUMENTS, layout: layoutFor(640, FW.INSTRUMENTS, [13, 14], FW.ORDER), presets: FW.PRESETS, fallback: FW.DEFAULT,
  saw: 'Saw Wave', square: 'Saw Wave', kits: ['Kit 1'], plain: { 'Saw Wave': 'saw', 'Sine Wave': 'sine' },
  doc: 'Not covered: viewing angle (not reachable over MIDI).',
});
