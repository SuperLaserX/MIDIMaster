// The CVP-609 editor against the program of the unit in our SH-4 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-609.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp609', {
  identity: 'f07e7f0602430043231902000001f7', blocks: 6, held: 8, types: 773, harmonies: 45, kits: [[127, 0], [126, 0]],
  organSwap: true,
  at: { organ: 0x8f9085cc, tempo: 0x8eb7f308, chord: 0x8eb7f414, pitch: 0x8efa6bb5, pitchPart: 0x8efa6bb6, harmony: 0x8efa6bb4, octave: 0x8ecbf029, parts: [0x8eb89eec, 0x8eb89eed, 0x8eb89eef], section: 0x8eb89ef6, depths: { 'String Resonance Depth': 0x8efa66e0, 'Sustain Sample Depth': 0x8efa66e1, 'Key Off Sampling Depth': 0x8efa66e2, 'Soft Pedal Depth': 0x8efa66e3 } },
});
