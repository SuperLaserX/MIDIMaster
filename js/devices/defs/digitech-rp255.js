// DigiTech RP255, guitar multi-effects with modelled amps: editor over USB, from the parts of the RP family (digitech-rp-common.js, digitech-rp-preset.js). Built from documents, not checked on a unit:
// docs/devices/digitech-rp-family.md.
import { makeRp } from './digitech-rp-common.js';
import { RP255 } from './digitech-rp-models.js';
import { makePreset } from './digitech-rp-preset.js';

export const P = makePreset(RP255);
export const { def, simulate, slotName, _test } = makeRp(RP255, P);
export default def;
