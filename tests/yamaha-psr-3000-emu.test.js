// The PSR-3000 editor against the program of the unit in our SH-3 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-psr-3000.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'psr3000', {
  identity: 'f07e7f0602430044000018000001f7', blocks: 3, types: 354, harmonies: 61, leds: ['83', '82', '84'],
  at: { organ: 0x8cf4a6f4, tempo: 0x8cf6c838, chord: 0x8cf6c8ec, pitch: 0x8d390032, pitchPart: 0x8d390033, harmony: 0x8d390031, octave: 0x8cf4f411 },
});
