// Korg Kaoss Pad KP3 (2006, system 2.00), from its MIDI implementation 1.1 and Korg's effect program list. docs/devices/korg-kaoss-pad-kp3.md
import { kaossPad } from './korg-kaosspad.js';
import { FIRST } from './korg-kaosspad-names.js';

export default kaossPad({
  id: 'korg-kaoss-pad-kp3', name: 'Kaoss Pad KP3', product: 0x78, short: true, programs: FIRST, version: 2, motion: false, menus: false,
  coverage: 'Edits and stores the eight program memories, and every global setting with the assignments of External Control. Plays the pad and all 128 programs. Reads and writes the four sample banks as WAV files. A recorded pad motion is kept, not edited. Built from the MIDI implementation of the unit; not checked with the unit or its program.',
});
