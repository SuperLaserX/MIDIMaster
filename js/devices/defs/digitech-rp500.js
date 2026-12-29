// DigiTech RP500, guitar multi-effects with modelled amps: editor over USB, from the parts of the RP family (digitech-rp-common.js). Built from documents, not checked on a unit: docs/devices/digitech-rp500.md.
import { makeRp } from './digitech-rp-common.js';
import { RP500 } from './digitech-rp-models.js';
import * as P from './digitech-rp500-preset.js';

export { pack, unpack, pushValue } from './digitech-rp-common.js';
export const { def, simulate, slotName, _test } = makeRp(RP500, P);
export default def;
