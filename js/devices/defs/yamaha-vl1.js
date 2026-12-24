// Yamaha VL1 Virtual Acoustic Synthesizer (OS V2.00): queue row 86. docs/devices/yamaha-vl1.md.

import { vlEditor, slotText } from './yamaha-vl1-editor.js';

export { slotText };
export default vlEditor({
  id: 'yamaha-vl1', name: 'VL1', elements: 2, banks: 8, os: true,
  where: { midi: 'UTILITY, F1 (Sys), 3:MIDI Setting', protect: 'UTILITY, F1 (Sys), 7:Miscellaneous' },
});
