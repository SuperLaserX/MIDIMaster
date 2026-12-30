// The PSR-S900 editor against the program of the unit in our SH-3 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-psr-s900.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 's900', {
  identity: 'f07e7f0602430044000003000001f7', blocks: 3, types: 365, harmonies: 61, leds: ['2e', '2f', '2d'],
  at: { organ: 0x8d4be46d, tempo: 0x8d0dd0e0, chord: 0x8cd569d0, pitch: 0x8d4be3eb, pitchPart: 0x8d4be3ec, harmony: 0x8d4be3ea, octave: 0x8d074415 },
});
