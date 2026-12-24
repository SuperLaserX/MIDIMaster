// Korg KARMA (OS 2.0): the TRITON's sounds without its arpeggiators and with the KARMA functions in their place: generated
// effects (1190 presets, 320 user GEs) in one module of a program and four of a combination or song, two scenes of eight
// knobs and two switches, RT parameters, dynamic MIDI and chord triggers. korg-triton-def.js builds it from
// korg-triton-model.js KORG_KARMA; what is its own: korg-karma-codec.js (messages, records), -params.js (the KARMA
// functions), -ge.js (the GEs), -files.js (PCG, SNG, KGE). Mapped from the OS image, run in an SH-3 interpreter; no unit
// here. docs/devices/korg-karma.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { KORG_KARMA } from './korg-triton-model.js';
import { KORG_KARMA_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(KORG_KARMA, {
  setup: KORG_KARMA_SETUP,
  coverage: 'Edits every KARMA object over MIDI: programs, EXB-MOSS programs, combinations, songs, cue lists, global settings, drum kits and the KARMA functions with the user GEs. Every value as the KARMA shows it, read from its OS 2.0. Not checked on hardware.',
});
export default def;
export const _test = test;
