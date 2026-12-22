// Korg microX (OS 1.05; the X50 shares the OS): programs, combinations, multis, global settings, drum kits, arpeggio
// patterns and external control sets, every value as the unit's own screens show it (read from the OS image:
// re/korg/microx/work/fw_params.md), the UTILITY commands, Korg's microX Editor files and PCG import / export, and the
// realtime controls. Over USB ("microX 1 KEYBOARD" / "microX 1 SOUND") or MIDI IN / OUT. docs/devices/korg-microx.md.
//
// The definition is built by korg-microx-def.js from the microX's differences to the X50 (korg-microx-model.js).

import { buildKorgX } from './korg-microx-def.js';
import { MICROX } from './korg-microx-model.js';

const { def, test } = buildKorgX(MICROX);
export default def;
export const _test = test;
export const { keep, incoming, editKey } = test;
