// Roland Jupiter-80: the editor of roland-jupiter-common.js with what its own OS 2.11 holds. docs/devices/roland-jupiter80.md

import * as FW from './roland-jupiter80-fw.js';
import { jupiterEditor } from './roland-jupiter-common.js';

export const MODEL = [0x00, 0x00, 0x55];
export const { def, _test } = jupiterEditor({
  id: 'roland-jupiter80', N: 'Jupiter-80', MODEL, family: 0x55, os: '2.11', FW,
  knobs: { card: 'Knobs E1 to E4', names: ['E1', 'E2', 'E3', 'E4'], parts: [0, 1, 2, 3] },
  likes: ['roland-jupiter50'],
  // MIDI Implementation, address map: four layers of a live set; the Solo and Percussion parts of a registration
  voiceReserve: { lcommon: [33, 4], rcommon: [20, 2] },
  // Owner's Manual p. 83 and 85
  setup: { id: 'MENU: System, SETUP tab, MIDI', rx: 'MENU: System, SETUP tab, MIDI Tx/Rx', keep: 'Touch SYSTEM WRITE to keep it after power off.' },
});
export default def;
