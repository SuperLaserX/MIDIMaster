// Korg TRITON Extreme (61, 76 and 88 keys; OS 1.0.6): the TRITON STUDIO's sounds, songs and memory with the further banks
// called H-N, the Valve Force tube in every program, combination and song, eight more sample banks in ROM and USB MIDI; no
// audio tracks and no EXB-PCM boards. korg-triton-def.js builds it from korg-triton-model.js TRITON_EXTREME, with what its OS
// has another way in korg-triton-extreme-data.js. Mapped from the OS image, run in an SH-3 interpreter; no unit here.
// docs/devices/korg-triton-extreme.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON_EXTREME } from './korg-triton-model.js';
import { KORG_TRITON_EXTREME_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON_EXTREME, {
  setup: KORG_TRITON_EXTREME_SETUP,
  coverage: 'Edits every TRITON Extreme object over USB or MIDI: programs, EXB-MOSS programs, combinations, songs, cue lists, global settings, drum kits and user arpeggio patterns. Every value as the TRITON Extreme shows it, read from its OS 1.0.6. Not checked on hardware.',
});
export default def;
export const _test = test;
