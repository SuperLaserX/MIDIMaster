// Roland SC-8820 (roland-sc8820.js) against its demo unit; the demo unit is held to the unit's own OS in
// tests/roland-sc8820-emu.test.js.
import def, { SC } from '../js/devices/defs/roland-sc8820.js';
import { unitTests } from './helpers/roland-sc8820-unit.js';

unitTests({ def, SC, id: 'roland-sc8820', others: ['roland-scd70', 'roland-sc8850', 'roland-sc88pro', 'roland-sk88pro', 'roland-sc88', 'roland-sc88vl'] });
