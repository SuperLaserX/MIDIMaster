// E-mu Carnaval. The family module does the work
// (emu-proteus-common.js; docs/devices/emu-orbit.md).
import { proteusDevice } from './emu-proteus-common.js';
import * as FW from './emu-carnaval-fw.js';
import { layoutFor } from './emu-proteus-params.js';

export default proteusDevice({
  id: 'emu-carnaval', name: 'Carnaval', second: true, beats: true, product: 0x0a, number: 4, version: '100', words: 136, chorus: 15,
  lists: FW, names: FW.INSTRUMENTS, layout: layoutFor(640, FW.INSTRUMENTS, [15, 16]), presets: FW.PRESETS, fallback: FW.DEFAULT,
  saw: 'Sawtooth', square: 'Square', kits: ['kit:GMIDIsh'], plain: { Sawtooth: 'saw', Square: 'square', Triangle: 'triangle', 'Sine Wave': 'sine' },
  doc: 'Not covered: viewing angle (not reachable over MIDI).',
});
