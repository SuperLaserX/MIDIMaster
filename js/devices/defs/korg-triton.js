// Korg TRITON (61 keys, TRITON pro, TRITON proX; OS 2.5.3): program banks A-E (F with an EXB-MOSS board), combination banks
// A-D, five insert effects, 200 songs and 20 cue lists. korg-triton-def.js builds it from korg-triton-model.js TRITON,
// with what its OS has another way than the TRITON-Rack's in korg-triton-classic-data.js. Mapped from the OS image, run in
// an SH-3 interpreter; no unit here. docs/devices/korg-triton.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON } from './korg-triton-model.js';
import { KORG_TRITON_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON, {
  setup: KORG_TRITON_SETUP,
  coverage: 'Edits every TRITON object over MIDI: programs, EXB-MOSS programs, combinations, songs, cue lists, global settings, drum kits and user arpeggio patterns. Every value as the TRITON shows it, read from its OS 2.5.3. Not checked on hardware.',
});
export default def;
export const _test = test;
