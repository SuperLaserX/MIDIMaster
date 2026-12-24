// The first Alpha Base's messages, layout and settings: those of the Mk II (jomox-alphabase-mk2-memory.js, -params.js) with
// what its own OS does another way (AlphaBas.bin, run in the emulator; docs/devices/jomox-alphabase.md).
import * as MK2 from './jomox-alphabase-mk2-memory.js';
import { settingsOf } from './jomox-alphabase-mk2-params.js';

export const M = { ...MK2, ...MK2.messages(0x5d) };
export const X = settingsOf({ first: true, kitDump: M.kitDump });
