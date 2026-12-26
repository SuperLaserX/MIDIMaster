// The Roland JUPITER-50 editor against the unit's own OS in tools/roland/sn (skipped without the tools or the images): requests, names, sending back what plays now.
// The tests: helpers/jupiter-emu-read.js, shared with the JUPITER-80.
import { readTests } from './helpers/jupiter-emu-read.js';
import unit from './helpers/jupiter50-emu.js';

readTests(unit);
