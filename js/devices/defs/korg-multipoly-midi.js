// Korg multi/poly (original and module: one firmware, OS 1.1.2): what the editor does over MIDI. The page and its
// messages are korg-cp-midi.js's, shared with the modwave: both programs have the same MIDI receivers and MIDI-CI
// resources. No multi/poly has been asked yet.
//
// Of the multi/poly itself:
//   identity       family EF -> 6F 01; models 01 (original) and 08 (module), read from its program (ProductHardware's
//                  functions; a third model number, 11, has no name there)
//   Mod Knobs      four, of the performance (its program has four CC assignments and Scale Select, as the modwave's);
//                  the CCs as a unit ships are the modwave's [inferred: 24-27, Scale Select 9; the unit's own come
//                  over MIDI-CI]
//   Kaoss Physics  on its touch pad, as the modwave's
//   program change 0-63: a slot of the current Set List, as the modwave's
// Never sent: F0 42 22 ... (the factory test page's SysEx; the page is in this program too).

import { createMidi } from './korg-cp-midi.js';

export const MIDI = createMidi({
  name: 'multi/poly',
  port: /multi[\s/_-]*poly/i,
  familyCode: Object.freeze([0x6f, 0x01]),
  models: Object.freeze([
    { key: 'original', code: [0x01, 0x00], label: 'multi/poly' },
    { key: 'module', code: [0x08, 0x00], label: 'multi/poly module' },
  ]),
  knobCc: Object.freeze([24, 25, 26, 27]),
  demoKnobs: [['Brightness', 0, true], ['Movement', 0, true], ['Width', 0, false], ['Drive', 250, false]],
  demoVersion: [1, 1, 2, 0, 0, 0, 0, 0],
});
