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
  coverage: 'Edits every KARMA object over MIDI, every value as the KARMA shows it (read from its OS 2.0): programs (oscillators, filters, amps, LFOs, EGs, five insert and two master effects, the Performance Editor), EXB-MOSS programs (13 oscillator models), combinations (8 timbres), songs (16 tracks, Tone Adjust, meter and tempo, mute, play loops, names, patterns, RPPR), cue lists, global settings (user scales, category names, KARMA controllers) and 64 drum kits (drum map). The KARMA functions whole: one module in a program, four in a combination or song, the 1190 preset GEs with their own parameter names and ranges, both scenes, RT parameters, dynamic MIDI, seeds, chord triggers, and the 320 user GEs. Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands; the realtime controls; its PCG, SNG and KGE files; complete dumps bank by bank and the Head Library.',
});
export default def;
export const _test = test;
