// The CVP-309 / CVP-307 editor against the program of the unit in our SH-3 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-309.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp309', {
  identity: 'f07e7f0602430043000018000001f7', blocks: 5, types: 432, harmonies: 61, leds: ['83', '82', '84'],
  at: { organ: 0x8e33dba0, tempo: 0x8e35fce8, chord: 0x8e35fd9c, pitch: 0x8e776106, pitchPart: 0x8e776107, harmony: 0x8e776105, octave: 0x8e3428c1, depths: { 'String Resonance Depth': 0x8e775d65, 'Sustain Sample Depth': 0x8e775d66, 'Key Off Sampling Depth': 0x8e775d67, 'Soft Pedal Depth': 0x8e775d68 } },
});
