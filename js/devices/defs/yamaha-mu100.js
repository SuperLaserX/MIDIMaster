// Yamaha MU100R Tone Generator: queue row 86. The MU family's editor for the units with two part groups (yamaha-xg-mu-editor.js)
// with the MU100R's own tables. docs/devices/yamaha-mu100.md.

import * as data from './yamaha-mu100-data.js';
import { SWITCH } from './yamaha-xg-mu.js';
import { muEditor } from './yamaha-xg-mu-editor.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { withPlgVh } from './yamaha-plg-vh.js';

const { def, _test } = muEditor({
  name: 'MU100R', family: 'yamaha-mu100', data, romFile: "the MU100R's program ROM (2 MB)",
  insertions: 2, wide: [5, 6, 7, 8], insertName: 'Insertion', insertPart: 'Ins# Part', eqType5: 'Concert', eqLock: 'Mlt EQ Lock',
  partEq: true, eqShapes: false, pushLimits: false, outSel: true, mapAt: 12,
  // the places of an A/D part it uses; the others stay at 0
  adOnly: [0, 3, 4, 0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x32, 0x33, 0x35, 0x39, 0x3a, 0x3b, 0x40, 0x59, 0x60],
  settingsMore: [
    [10, 'Drum edit by note', { ...SWITCH, help: 'On: while the display shows the instruments of a drum setup, a note picks its instrument. On the unit the MUTE key switches it there; it has no name for it.' }],
    [11, 'OutSel Lock', { ...SWITCH, help: 'On: the unit takes no change of the outputs (OutPtSel) over MIDI, from this editor either.' }],
    [12, 'Map', { options: [[0, 'MU basic'], [1, 'MU100Native']], help: 'The voices of bank 000: those of the MU basic or the MU100R\'s own (marked #). Banks 126 (own) and 127 (basic) have them whatever is set here.' }],
  ],
  adStereo: true,
  perf: { later: true, memories: 100, bank2: true },
  relatives: ['yamaha-mu90', 'yamaha-mu80', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
  identity: [0x00, 0x03, 0, 0, 0, 1],
});
export default withPlgVh(withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'MU100R'), 'MU100R'), 'MU100R'), 'MU100R'), 'MU100R'), 'MU100R', 32);
export { _test };
