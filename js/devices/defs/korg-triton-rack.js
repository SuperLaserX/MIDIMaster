// Korg TRITON-Rack (OS 1.5.2): the classic TRITON design as a rack: program banks A-E (F with an EXB-MOSS board) and
// EXB-A-H, five insert effects, 200 multis. korg-triton-def.js builds it from korg-triton-model.js TRITON_RACK. Mapped
// from the OS image, run in an SH-3 interpreter; no unit here. docs/devices/korg-triton-rack.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON_RACK } from './korg-triton-model.js';
import { KORG_TRITON_RACK_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON_RACK, {
  setup: KORG_TRITON_RACK_SETUP,
  coverage: 'Edits every TRITON-Rack object over MIDI: programs, EXB-MOSS programs, combinations, multis, global settings, drum kits and user arpeggio patterns. Every value as the TRITON-Rack shows it, read from its OS 1.5.2. Not checked on hardware.',
});
export default def;
export const _test = test;
