// The Roland JUPITER-50 editor against the unit's own OS in tools/roland/sn (skipped without the tools or the images): the texts of the settings are those of its screens.
// The tests: helpers/jupiter-emu-text.js, shared with the JUPITER-80.
import { textTests } from './helpers/jupiter-emu-text.js';
import unit from './helpers/jupiter50-emu.js';

textTests(unit);
