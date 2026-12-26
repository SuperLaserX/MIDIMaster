// The Roland VB-99 editor against the unit's own OS (tests/helpers/vg-emu.js; skipped without the tools or the images). VG_ALL=1: every kind of favorite.
import { suite, sameFiles } from './helpers/vg-emu.js';

sameFiles('VB-99: the tracked parameter file is what the generator reads from the OS', ['vb99'], 'gen_vg99', (dir) => ['vb99', '--out', dir], [['roland-vb99-fw.js', 'roland-vb99-fw.js']]);
sameFiles('VG-99 / VB-99: the tracked block tables are what the generator reads from the OS', ['vg99', 'vb99'], 'gen_vgblocks', (dir) => [`${dir}/b.js`], [['b.js', 'roland-vg-blocks.js']]);
await suite('vb99');
