// Korg X50: the microX's OS 1.05 with its model bit clear (re/korg/microx/work/fw_params.md section 8), so the
// microX's editor with the X50's differences (korg-microx-model.js): program banks A-D, no external control sets, its
// 470 multisamples and 518 drumsamples, drum kits 00-15 INT, pitch bend and modulation wheels in place of the joystick,
// identity member 01, model flag 0 in the program and all data dumps. docs/devices/korg-x50.md.

import { buildKorgX } from './korg-microx-def.js';
import { X50 } from './korg-microx-model.js';

const { def, test } = buildKorgX(X50);
export default def;
export const _test = test;
