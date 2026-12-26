// The JUPITER-80 for the emulator tests (jupiter-emu.js): its own OS 2.11 in tools/roland/sn/jp80.mjs, and where that OS keeps things.
import { existsSync } from 'node:fs';
import def, { _test as T, MODEL } from '../../js/devices/defs/roland-jupiter80.js';
import * as FW from '../../js/devices/defs/roland-jupiter80-fw.js';
import { jupiterEmu } from './jupiter-emu.js';

const tool = new URL('../../tools/roland/sn/jp80.mjs', import.meta.url), M = existsSync(tool) ? await import(tool) : null;
export default jupiterEmu({
  N: 'JUPITER-80', id: 'roland-jupiter80', gen: [], fw: 'roland-jupiter80-fw.js', def, T, MODEL, FW, have: M?.haveJp80(), boot: (o) => M.boot80(o),
  main: (u) => u.c1, midiIn: (u) => u.c1.scif[0], midiOut: (u) => u.sa.scif[0], restart: (flash) => M.boot80({ flash, cycles: 1e8 }),
  screens: [0x0c0fac58, 0x0f13f198], pages: { registration: [5, 6, 7, 8, 9, 10, 30], liveset: [11, 12, 21], tone: [24, 25], system: [0, 1, 2, 4] },
  flash: { sector: 0x20000, from: 0x9e0000, sectors: 27, few: [0, 24, 26], start: [0, 0] },
});
