// Roland SC-D70 (roland-scd70.js) against its demo unit; the demo unit is held to the unit's own OS in
// tests/roland-scd70-emu.test.js.
import def, { SC } from '../js/devices/defs/roland-scd70.js';
import { unitTests } from './helpers/roland-sc8820-unit.js';

unitTests({ def, SC, id: 'roland-scd70', others: ['roland-sc8820', 'roland-sc8850', 'roland-sc88pro', 'roland-sk88pro', 'roland-sc88', 'roland-sc88vl'] });
