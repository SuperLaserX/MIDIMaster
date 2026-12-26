// The JUPITER-50 for the emulator tests (jupiter-emu.js): its own OS 1.11 in tools/roland/sn/jp50.mjs, and where that OS keeps things.
import { existsSync } from 'node:fs';
import def, { _test as T, MODEL } from '../../js/devices/defs/roland-jupiter50.js';
import * as FW from '../../js/devices/defs/roland-jupiter50-fw.js';
import { jupiterEmu } from './jupiter-emu.js';

const tool = new URL('../../tools/roland/sn/jp50.mjs', import.meta.url), M = existsSync(tool) ? await import(tool) : null;
export default jupiterEmu({
  N: 'JUPITER-50', id: 'roland-jupiter50', gen: ['jp50'], fw: 'roland-jupiter50-fw.js', def, T, MODEL, FW, have: M?.haveJp50(), boot: (o) => M.boot50(o),
  system: 50, bare: [[/%$|^D\d+:\d+W$/, /^\d+$/]], // 51 settings on its system pages; its delay page of Solo and Percussion shows bare numbers
  main: (u) => u.c, midiIn: (u) => u.s.scif[0], midiOut: (u) => u.s.scif[0], restart: (flash) => M.boot50({ flash: [flash], cycles: 1e8 }),
  screens: [0x0c0fb944, 0], pages: { registration: [5, 6, 7, 8, 9, 10, 29], liveset: [11, 12, 21], tone: [23, 24], system: [0, 1, 2, 4] },
  flash: { sector: 0x10000, from: 0x490000, sectors: 54, few: [0, 48, 53], start: [2, 1] }, // a start writes two words of its own at 350000
});
