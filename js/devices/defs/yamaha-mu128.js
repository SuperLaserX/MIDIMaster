// Yamaha MU128 Tone Generator: queue row 86. The MU family's editor for the units with several part groups (yamaha-xg-mu-editor.js)
// with the MU128's own tables: 64 parts on four MIDI ports. docs/devices/yamaha-mu128.md.

import * as data from './yamaha-mu128-data.js';
import { SWITCH } from './yamaha-xg-mu.js';
import { muEditor } from './yamaha-xg-mu-editor.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { withPlgVh } from './yamaha-plg-vh.js';

const { def, _test } = muEditor({
  name: 'MU128', family: 'yamaha-mu128', data,
  parts: 64, channelHelp: 'The MIDI channel the part receives: A01-A16 at the input MIDI IN A, B01-B16 at MIDI IN B, C and D only through the computer connection (TO HOST).',
  modes: [[0, 'XG'], [1, 'TG300B'], [3, 'PFM']], kitBank127: true, perfAll: false, keysFromPfm: true, pfmDeaf: true, rcvOn: 'RcvSysOn', reservePool: 32,
  insertions: 2, wide: [5, 6, 7, 8], wideAsked: true, insertName: 'Insertion', insertPart: 'Ins# Part', eqType5: 'Concert', eqLock: 'Mlt EQ Lock',
  partEq: true, eqShapes: false, pushLimits: false, mapAt: 12,
  // the places of an A/D part it uses; the others stay at 0
  adOnly: [0, 3, 4, 0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x30, 0x32, 0x33, 0x35, 0x39, 0x3a, 0x3b, 0x40, 0x59, 0x60],
  settingsMore: [
    [10, 'Drum edit by note', { ...SWITCH, help: 'On: while the display shows the instruments of a drum setup, a note picks its instrument. On the unit the MUTE key switches it there; it has no name for it.' }],
    [11, 'OutSel Lock', { ...SWITCH, help: 'Kept by the MU128 without a use anything of it shows: it has no individual outputs (on the MU100R it locks their choice).' }],
    [12, 'Map', { options: [[0, 'MU basic'], [1, 'MU100Native']], help: 'The voices of bank 000: those of the MU basic or the MU100\'s own (marked #). Banks 126 (own) and 127 (basic) have them whatever is set here.' }],
  ],
  adStereo: true,
  perf: { later: true, memories: 100, bank2: true, oldBank: true, plugins: 3 },
  relatives: ['yamaha-mu100', 'yamaha-mu90', 'yamaha-mu80', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
  identity: [0x42, 0x03, 0, 0, 0, 1],
});
export default withPlgVh(withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'MU128'), 'MU128'), 'MU128'), 'MU128'), 'MU128'), 'MU128', 64);
export { _test };
