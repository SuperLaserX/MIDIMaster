// Korg TRITON Le (61 / 76 / 88; OS 1.5.1): the microX's ancestor, so the microX's editor with the Le's differences
// (korg-microx-model.js TRITON_LE, its tables korg-tritonle-data.js: the microX's, patched from the Le's OS image):
// family 63, program banks A-D, combinations without Tone Adjust, drum kits 00-15 INT / 16-23 User / 24-32 GM, arpeggio
// patterns U000-U199 INT / U200-U215 User, the sequencer's songs and cue lists in place of the multis (one sequence data
// dump, 48), the global's audio inputs, the Le 88's Piano multisample bank, MIDI IN / OUT only, its own PCG files.
// Mapped from the OS image and Korg's MIDI Implementation; no unit here. docs/devices/korg-triton-le.md.

import { buildKorgX } from './korg-microx-def.js';
import { TRITON_LE } from './korg-microx-model.js';

const { def, test } = buildKorgX(TRITON_LE);
export default def;
export const _test = test;
