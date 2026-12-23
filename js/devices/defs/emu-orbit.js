// E-mu Orbit 9090 (software 1.x and 2.00). The family module does the work
// (emu-proteus-common.js; docs/devices/emu-orbit.md).
import { proteusDevice } from './emu-proteus-common.js';
import * as FW from './emu-orbit-fw.js';
import { layoutFor } from './emu-proteus-params.js';

export default proteusDevice({
  id: 'emu-orbit', name: 'Orbit 9090', second: true, beats: true, product: 0x0a, number: 2, version: '200', words: 136, chorus: 15,
  lists: FW, names: FW.INSTRUMENTS, layout: layoutFor(640, FW.INSTRUMENTS, [11, 12]), presets: FW.PRESETS, fallback: FW.DEFAULT,
  saw: 'CZ Saw', square: 'CZ square', kits: ['Dance Kit 1'], plain: { 'CZ Saw': 'saw', 'CZ square': 'square', 'Sine Wave': 'sine', 'White Noise': 'noise' },
  doc: 'Software 1.x has fewer settings, and no user beats and songs over MIDI. Not covered: viewing angle (not reachable over MIDI).',
});
