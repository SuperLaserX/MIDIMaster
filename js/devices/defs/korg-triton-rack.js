// Korg TRITON-Rack (OS 1.5.2): the classic TRITON design as a rack: program banks A-E (F with an EXB-MOSS board) and
// EXB-A-H, five insert effects, 200 multis. korg-triton-def.js builds it from korg-triton-model.js TRITON_RACK. Mapped
// from the OS image, run in an SH-3 interpreter; no unit here. docs/devices/korg-triton-rack.md.

import { buildKorgTriton } from './korg-triton-def.js';
import { TRITON_RACK } from './korg-triton-model.js';
import { KORG_TRITON_RACK_SETUP } from './unit-setup-common.js';

const { def, test } = buildKorgTriton(TRITON_RACK, {
  setup: KORG_TRITON_RACK_SETUP,
  coverage: `Edits every TRITON-Rack object over MIDI, every value as the TRITON-Rack shows it (read from its OS 1.5.2): programs of every bank (oscillators, filters, amps, LFOs, EGs, arpeggiator, five insert and two master effects with each of the 103 types' settings, the Performance Editor), EXB-MOSS programs (13 oscillator models), combinations (8 timbres), multis (16 tracks, names, patterns, RPPR), global settings (user scales, category names), 144 drum kits (drum map) and 328 user arpeggio patterns (step grid). Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, GM Initialize, step editing...); the realtime controls; its PCG and .SNG files; complete dumps bank by bank and the Head Library.`,
});
export default def;
export const _test = test;
