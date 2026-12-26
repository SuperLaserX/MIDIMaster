// The Roland JUPITER-80 editor against the unit's own OS in tools/roland/sn (skipped without the tools or the images): what the editor sends is stored and read back.
// The tests: helpers/jupiter-emu-edit.js, shared with the JUPITER-50.
import { editTests } from './helpers/jupiter-emu-edit.js';
import unit from './helpers/jupiter80-emu.js';

editTests(unit);
