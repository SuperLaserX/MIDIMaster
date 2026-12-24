// Korg TRITON STUDIO (61, 76 and 88 keys; OS 2.0.2): the TRITON with the Rack's EXB program and combination banks (seven of
// them), 144 kits, 507 user patterns, and songs with two audio tracks and six Tone Adjusts a track. korg-triton-def.js
// builds it from korg-triton-model.js TRITON_STUDIO, with what its OS has another way in korg-triton-studio-data.js. Mapped
// from the OS image, run in an SH-3 interpreter; no unit here. docs/devices/korg-triton-studio.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON_STUDIO } from './korg-triton-model.js';
import { KORG_TRITON_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON_STUDIO, {
  setup: KORG_TRITON_SETUP,
  coverage: 'Edits every TRITON STUDIO object over MIDI: programs, EXB-MOSS programs, combinations, songs, cue lists, global settings, drum kits and user arpeggio patterns. Every value as the TRITON STUDIO shows it, read from its OS 2.0.2. Not checked on hardware.',
});
export default def;
export const _test = test;
