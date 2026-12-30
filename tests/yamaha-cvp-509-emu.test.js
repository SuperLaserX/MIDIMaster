// The CVP-509 editor against the program of the unit in our SH-3 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-509.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp509', {
  identity: 'f07e7f0602430043000003000001f7', blocks: 6, held: 8, types: 697, harmonies: 61, leds: ['0c', '0d', '0b'],
  at: { organ: 0x8e379a60, tempo: 0x8de4108c, chord: 0x8de41134, pitch: 0x8e3799dd, pitchPart: 0x8e3799de, harmony: 0x8e3799dc, octave: 0x8ddb3b1d, depths: { 'String Resonance Depth': 0x8e37963c, 'Sustain Sample Depth': 0x8e37963d, 'Key Off Sampling Depth': 0x8e37963e, 'Soft Pedal Depth': 0x8e37963f } },
});
