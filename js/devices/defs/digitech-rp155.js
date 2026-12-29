// DigiTech RP155, guitar multi-effects with modelled amps: editor over USB, from the parts of the RP family (digitech-rp-common.js, digitech-rp-preset.js). Built from documents, not checked on a unit:
// docs/devices/digitech-rp-family.md.
import { makeRp } from './digitech-rp-common.js';
import { RP155 } from './digitech-rp-models.js';
import { makePreset } from './digitech-rp-preset.js';

export const P = makePreset(RP155);
export const { def, simulate, slotName, _test } = makeRp(RP155, P);
export default def;
