// The CVP-709 editor against the program of the unit in our SH-4 board: tests/helpers/yamaha-arranger-sh3.js. Not a check on hardware.
import def from '../js/devices/defs/yamaha-cvp-709.js';
import { arrangerTests } from './helpers/yamaha-arranger-sh3.js';

arrangerTests(def, 'cvp709', {
  identity: 'f07e7f0602430043481b00000001f7', blocks: 6, held: 8, types: 813, harmonies: 45, kitStays: true,
  organSwap: true,
  at: { organ: 0x8fab2f70, tempo: 0x8efd8be4, chord: 0x8efd8cf0, pitch: 0x8f2e0a71, pitchPart: 0x8f2e0a72, harmony: 0x8f2e0a70, octave: 0x8f1585e3, parts: [0x8efeb3ec, 0x8efeb3ed, 0x8efeb3ef], section: 0x8efeb3f6, depths: { 'String Resonance Depth': 0x8f2e059c, 'Sustain Sample Depth': 0x8f2e059d, 'Key Off Sampling Depth': 0x8f2e059e, 'Soft Pedal Depth': 0x8f2e059f } },
});
