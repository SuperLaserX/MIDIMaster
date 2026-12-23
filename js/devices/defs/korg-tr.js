// Korg TR (61 / 76 / 88; OS 1.0.4): the TRITON Le's successor, so the Le's editor with the TR's differences
// (korg-microx-model.js TR, its tables korg-tr-data.js: the Le's, patched from the TR's OS image): 425 ROM and 45 EX
// multisamples, 417 ROM and 101 EX drumsamples, USB MIDI beside MIDI IN / OUT, MIDI Clock Ext-USB. The data format, PCG
// and .SNG files are the Le's. Mapped from the OS image and Korg's documents; no unit here. docs/devices/korg-tr.md.

import { buildKorgX } from './korg-microx-def.js';
import { TR } from './korg-microx-model.js';

const { def, test } = buildKorgX(TR);
export default def;
export const _test = test;
