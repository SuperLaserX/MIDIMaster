// The KROME editor against the unit's own program in an emulator (tests/helpers/korg-m50-emu.js). Needs re/korg/krome; skipped without it.
import { existsSync } from 'node:fs';
import def, { _test } from '../js/devices/defs/korg-krome.js';
import { emulatorTests, at } from './helpers/korg-m50-emu.js';

const FILE = { program: 'PPROGI', combi: 'PCOMBI' };
emulatorTests(def, _test, { program: at('re/korg/krome/img/MAINAPP.bin'), facFile: (kind, bank) => { const path = at(`re/korg/krome/fac/${FILE[kind]}${bank}`); return FILE[kind] && existsSync(path) ? { path, skip: 0 } : null; } });
