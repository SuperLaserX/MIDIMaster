// Korg TRITON (61 keys, TRITON pro, TRITON proX; OS 2.5.3): program banks A-E (F with an EXB-MOSS board), combination banks
// A-D, five insert effects, 200 songs and 20 cue lists. korg-triton-def.js builds it from korg-triton-model.js TRITON,
// with what its OS has another way than the TRITON-Rack's in korg-triton-classic-data.js. Mapped from the OS image, run in
// an SH-3 interpreter; no unit here. docs/devices/korg-triton.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON } from './korg-triton-model.js';
import { KORG_TRITON_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON, {
  setup: KORG_TRITON_SETUP,
  coverage: `Edits every TRITON object over MIDI, every value as the TRITON shows it (read from its OS 2.5.3): programs of every bank (oscillators, filters, amps, LFOs, EGs, arpeggiator, five insert and two master effects with each of the 103 types' settings, the Performance Editor), EXB-MOSS programs (13 oscillator models), combinations (8 timbres), songs (16 tracks, meter and tempo, mute, play loops, names, patterns, RPPR), cue lists, global settings (user scales, category names), 64 drum kits (drum map) and 232 user arpeggio patterns (step grid). Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, GM Initialize, step editing...); the realtime controls; its PCG and .SNG files; complete dumps bank by bank and the Head Library.`,
});
export default def;
export const _test = test;
