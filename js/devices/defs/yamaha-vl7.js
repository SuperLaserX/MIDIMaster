// Yamaha VL7 Virtual Acoustic Synthesizer (OS V2): the VL1's editor with one element and 64 voices, built from Yamaha's MIDI document for
// the VL1, VL1-m and VL7 Version 2 and the VL7's manual. No firmware of it was at hand: docs/devices/yamaha-vl7.md.

import { vlEditor } from './yamaha-vl1-editor.js';

export default vlEditor({
  id: 'yamaha-vl7', name: 'VL7', elements: 1, banks: 4,
  where: { midi: 'UTILITY, System, 3:MIDI Setting', protect: 'UTILITY, System, 6:Miscellaneous' },
});
