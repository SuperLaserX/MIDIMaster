// The Roland JUPITER-80 editor against the unit's own OS in tools/roland/sn (skipped without the tools or the images): storing in the user memory.
// The tests: helpers/jupiter-emu-store.js, shared with the JUPITER-50.
import { storeTests } from './helpers/jupiter-emu-store.js';
import unit from './helpers/jupiter80-emu.js';

storeTests(unit);
