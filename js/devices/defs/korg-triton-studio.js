// Korg TRITON STUDIO (61, 76 and 88 keys; OS 2.0.2): the TRITON with the Rack's EXB program and combination banks (seven of
// them), 144 kits, 507 user patterns, and songs with two audio tracks and six Tone Adjusts a track. korg-triton-def.js
// builds it from korg-triton-model.js TRITON_STUDIO, with what its OS has another way in korg-triton-studio-data.js. Mapped
// from the OS image, run in an SH-3 interpreter; no unit here. docs/devices/korg-triton-studio.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON_STUDIO } from './korg-triton-model.js';
import { KORG_TRITON_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON_STUDIO, {
  setup: KORG_TRITON_SETUP,
  coverage: `Edits every TRITON STUDIO object over MIDI, every value as the TRITON STUDIO shows it (read from its OS 2.0.2): programs of every bank (oscillators, filters, amps, LFOs, EGs, arpeggiator, five insert and two master effects with each of the 103 types' settings, the Performance Editor), EXB-MOSS programs (13 oscillator models), combinations (8 timbres), songs (16 tracks, Tone Adjust, two audio tracks, meter and tempo, mute, play loops, names, patterns, RPPR), cue lists, global settings (user scales, category names, S/P DIF and mLAN inputs), 144 drum kits (drum map) and 507 user arpeggio patterns (step grid). Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, GM Initialize, step editing...); the realtime controls; its PCG and .SNG files; complete dumps bank by bank and the Head Library.`,
});
export default def;
export const _test = test;
