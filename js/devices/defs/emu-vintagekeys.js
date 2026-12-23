// E-mu Vintage Keys and Vintage Keys Plus: one OS (the Plus holds a second sound bank, which the unit reports). The family module
// does the work (emu-proteus-common.js; docs/devices/emu-vintagekeys.md).
import { proteusDevice } from './emu-proteus-common.js';
import * as FW from './emu-vintagekeys-fw.js';
import { layoutFor } from './emu-proteus-params.js';

export default proteusDevice({
  id: 'emu-vintagekeys', name: 'Vintage Keys', second: true, product: 0x0a, number: 1, version: '103', words: 136, chorus: 15,
  lists: FW, names: FW.INSTRUMENTS, layout: layoutFor(512, FW.INSTRUMENTS, [6]), presets: FW.PRESETS, fallback: FW.DEFAULT,
  saw: 'Sawtooth', square: 'Square', kits: ['Drum Kit 1'], plain: { Sawtooth: 'saw', Square: 'square', Triangle: 'triangle', 'Oct 1 Sine': 'sine', 'Noise Non-X': 'noise' },
  doc: 'The Vintage Keys Plus is the same with its second sound bank. Not covered: viewing angle (not reachable over MIDI).',
});
