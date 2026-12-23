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
  coverage: `Edits every TRITON Extreme object over USB or MIDI, every value as the TRITON Extreme shows it (read from its OS 1.0.6): programs of every bank (oscillators with the names of its ten sample banks, filters, amps, LFOs, EGs, arpeggiator, five insert and two master effects with each of the 103 types' settings, Valve Force, the Performance Editor), EXB-MOSS programs (13 oscillator models), combinations (8 timbres), songs (16 tracks, Tone Adjust, meter and tempo, mute, play loops, names, patterns, RPPR), cue lists, global settings (user scales, category names, S/P DIF inputs), 144 drum kits (drum map) and 507 user arpeggio patterns (step grid). Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, Copy Valve Force, GM Initialize, step editing...); the realtime controls; its PCG and .SNG files; complete dumps bank by bank and the Head Library.`,
});
export default def;
export const _test = test;
