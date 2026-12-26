// The M50 editor against the unit's own program in an emulator (tests/helpers/korg-m50-emu.js). Needs re/korg/m50; skipped without it.
import def, { _test } from '../js/devices/defs/korg-m50.js';
import { emulatorTests, at } from './helpers/korg-m50-emu.js';

const FILE = { program: (b) => `PROGI${b}.BIN`, combi: (b) => `COMBI${b}.BIN`, pattern: () => 'APAT.BIN' };
emulatorTests(def, _test, { program: at('re/korg/m50/img/m50app.elf'), facFile: (kind, bank) => (FILE[kind] ? { path: at(`re/korg/m50/pkg_m50/STEP2/M50SYS/${FILE[kind](bank)}`), skip: 64 } : null) });
