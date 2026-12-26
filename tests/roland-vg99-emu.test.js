// The Roland VG-99 editor against the unit's own OS (tests/helpers/vg-emu.js; skipped without the tools or the images). VG_ALL=1: every kind of favorite.
import { suite, sameFiles } from './helpers/vg-emu.js';

sameFiles('VG-99: the tracked parameter file is what the generator reads from the OS', ['vg99'], 'gen_vg99', (dir) => ['vg99', '--out', dir], [['roland-vg99-fw.js', 'roland-vg99-fw.js']]);
await suite('vg99');
