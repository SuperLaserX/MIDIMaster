// The CVP-409 / CVP-407 editor against the program of the unit in our SH-3 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-409.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp409', {
  identity: 'f07e7f0602430043000003000001f7', blocks: 5, types: 451, harmonies: 61, leds: [null, '0c', '0d'],
  at: { organ: 0x8e86887d, tempo: 0x8e330750, chord: 0x8df9dc78, pitch: 0x8e8687fb, pitchPart: 0x8e8687fc, harmony: 0x8e8687fa, octave: 0x8e2c7a7d, depths: { 'String Resonance Depth': 0x8e86845a, 'Sustain Sample Depth': 0x8e86845b, 'Key Off Sampling Depth': 0x8e86845c, 'Soft Pedal Depth': 0x8e86845d } },
});
