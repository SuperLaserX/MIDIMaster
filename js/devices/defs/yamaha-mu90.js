// Yamaha MU90 Tone Generator: queue row 86. The MU family's editor for the units with two part groups (yamaha-xg-mu-editor.js) with
// the MU90's own tables. docs/devices/yamaha-mu90.md.

import * as data from './yamaha-mu90-data.js';
import { SWITCH } from './yamaha-xg-mu.js';
import { muEditor } from './yamaha-xg-mu-editor.js';

const { def, _test } = muEditor({
  name: 'MU90', family: 'yamaha-mu90', data, romFile: "the MU90's program ROM (1 MB)",
  insertions: 2, wide: [5, 6, 7, 8], insTailApart: true, insertName: 'Insertion', insertPart: 'Ins# Part', eqType5: 'Concert', eqLock: 'Mlt EQ Lock',
  partEq: true, eqShapes: false, pushLimits: false, waitsInterval: true, keysAfterDump: 2500,
  // the places of an A/D part it uses; the others stay at 0
  adOnly: [0, 3, 4, 0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x32, 0x33, 0x35, 0x39, 0x3a, 0x3b, 0x40, 0x59, 0x60],
  settingsMore: [[10, 'Drum edit by note', { ...SWITCH, help: 'On: while the display shows the instruments of a drum setup, a note picks its instrument. On the unit the MUTE key switches it there; it has no name for it.' }]],
  adStereo: true,
  perf: { later: true, memories: 100 },
  relatives: ['yamaha-mu80', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
  identity: [0x37, 0x02, 0, 0, 0, 1],
  drumTime: '9 minutes (5 with DumpIntrval 50)', drumsOnOpen: false,
  unitSetup: [{ name: 'DumpIntrval', value: '50', where: 'UTIL, SYSTEM, {enter} ENTER, then SELECT +; or the System page here', need: 'quick reading.', more: 'As delivered (150) the MU90 pauses three times as long after every answer.' }],
});
export default def;
export { _test };
