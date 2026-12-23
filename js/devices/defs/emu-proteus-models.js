// What sets the Proteus/1 and the Proteus/2 apart (docs/devices/emu-proteus1.md).
import * as FW from './emu-proteus-fw.js';
import * as P from './emu-proteus-params.js';

const FIRST = { product: 0x04, words: 128, lists: { ...FW, SOLO: ['Off', 'On'] }, names: FW.INSTRUMENTS, kits: ['Standard 1', 'Percussion1'], plain: { 'Oct 1 Sine': 'sine', 'Sine Wave': 'sine', 'Tri Wave': 'triangle', 'Square Wave': 'square', Sawtooth: 'saw', Noise: 'noise' }, doc: 'Not covered: viewing angle and demo (not reachable over MIDI).' };
export const MODELS = {
  1: { ...FIRST, id: 'emu-proteus1', name: 'Proteus/1', chorus: 0, layout: P.layoutFor(192, FW.INSTRUMENTS, [0]), presets: FW.PRESETS_1, fallback: FW.DEFAULT_1, saw: 'Buzzy Cyc 1', square: 'Low Odds', version: '205' },
  2: { ...FIRST, id: 'emu-proteus2', name: 'Proteus/2', chorus: 15, layout: P.layoutFor(192, FW.INSTRUMENTS, [1, 2], FW.ORDER_2), presets: FW.PRESETS_2, fallback: FW.DEFAULT_2, saw: 'Sawtooth', square: 'Square Wave', version: '220' },
};
