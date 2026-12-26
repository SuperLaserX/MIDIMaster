// Korg wavestate (original, SE, mkII, module: one firmware, OS 3.2.1): what the editor does over MIDI. The page and its
// messages are korg-cp-midi.js's, shared with the modwave: both programs have the same MIDI receivers and MIDI-CI
// resources (ChannelList, ProgramList, X-ParameterList, X-ProgramEdit). No wavestate has been asked yet.
//
// Of the wavestate itself:
//   identity       family DB -> 5B 01; models 05 (original), 1D (mkII), 14 (module) and 0D (SE, by elimination), read
//                  from its program (the functions beside the modwave's: ProductHardware +0x238 / +0x240)
//   Mod Knobs      eight for the performance and eight for each layer, with a CC each (UTILITY > MIDI CC Assign); the
//                  CCs as the unit ships: the owner's manual's table (Scale Select 9; 24-31; layers 80-87, 88-95,
//                  102-109, 110-117)
//   channel        all on the Global Channel, as the modwave's [assumed for the layers' knobs]
//   program change 0-63: a slot of the current Set List, as the modwave's
// Never sent: F0 42 22 ... (the factory test page's SysEx; the page is in this program too).

import { createMidi } from './korg-cp-midi.js';

const run = (from) => Object.freeze(Array.from({ length: 8 }, (_, i) => from + i));

export const MIDI = createMidi({
  name: 'wavestate',
  port: /wavestate/i,
  familyCode: Object.freeze([0x5b, 0x01]),
  models: Object.freeze([
    { key: 'original', code: [0x05, 0x00], label: 'wavestate' },
    { key: 'mk2', code: [0x1d, 0x00], label: 'wavestate mkII' },
    { key: 'module', code: [0x14, 0x00], label: 'wavestate module' },
    { key: 'se', code: [0x0d, 0x00], label: 'wavestate SE' },
  ]),
  // its program has the modwave's Kaoss Physics and its CCs, its panel no pad: the joystick is the Vector's
  noPad: 'The wavestate has no x-y pad, but its program takes these messages. Drag to move the ball; let go to throw it.',
  knobCc: run(24),
  layerCc: [{ layer: 'A', cc: run(80) }, { layer: 'B', cc: run(88) }, { layer: 'C', cc: run(102) }, { layer: 'D', cc: run(110) }],
  demoKnobs: ['Master Lane', 'Timing Lane', 'Sample Lane', 'Pitch Lane', 'Shape Lane', 'Gate Lane', 'Step Seq Lane', 'Speed'].map((n) => [n, 0, true]),
  demoVersion: [3, 2, 1, 0, 0, 0, 0, 0],
});
