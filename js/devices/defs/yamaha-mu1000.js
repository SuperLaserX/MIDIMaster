// Yamaha MU1000 Tone Generator (EX, OS V2): queue row 86. The MU128's editor (yamaha-mu128.js) with the MU1000's own tables, four
// insertion effects and its two output settings. docs/devices/yamaha-mu1000.md.

import * as data from './yamaha-mu1000-data.js';
import { SWITCH } from './yamaha-xg-mu.js';
import { muEditor } from './yamaha-xg-mu-editor.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { withPlgVh } from './yamaha-plg-vh.js';

const { def, _test } = muEditor({
  name: 'MU1000', family: 'yamaha-mu1000', data,
  parts: 64, channelHelp: 'The MIDI channel the part receives: A01-A16 at the input MIDI IN A, B01-B16 at MIDI IN B, C and D only through the computer connection (USB or TO HOST).',
  modes: [[0, 'XG'], [1, 'GS'], [3, 'PFM']], kitBank127: true, perfAll: false, keysFromPfm: true, pfmDeaf: true, rcvOn: 'RcvSysOn', reservePool: 32,
  insertions: 4, wide: [5, 6, 7, 8, 95, 96, 97, 98, 104, 118], wideAsked: true, eqTypeLast: true, insertName: 'Insertion', insertPart: 'Ins# Part', eqType5: 'Concert', eqLock: 'Mlt EQ Lock',
  partEq: true, eqShapes: false, pushLimits: false, mapAt: 12,
  // the places of an A/D part it uses; the others stay at 0
  adOnly: [0, 3, 4, 0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x30, 0x32, 0x33, 0x35, 0x39, 0x3a, 0x3b, 0x40, 0x59, 0x60],
  settingsMore: [
    [10, 'Drum edit by note', { ...SWITCH, help: 'On: while the display shows the instruments of a drum setup, a note picks its instrument. On the unit the MUTE key switches it there; it has no name for it.' }],
    [11, 'OutSel Lock', { ...SWITCH, help: 'Kept by the MU1000 without a use anything of it shows: it has no individual outputs (on the MU100R it locks their choice).' }],
    [12, 'Map', { options: [[0, 'MU basic'], [1, 'MU100Native']], help: 'The voices of bank 000: those of the MU basic or the MU100\'s own (marked #). Banks 126 (own) and 127 (basic) have them whatever is set here.' }],
    [14, 'Out', { options: [[0, 'Mixed'], [1, 'AD_Direct'], [2, 'AD_Direct+M']], help: 'What the outputs carry: everything mixed, or the A/D inputs passed on directly.' }],
    [15, 'DigiOutGain', { options: [[0, '0 dB'], [1, '+6 dB'], [2, '+12 dB']], help: 'The level of the digital output.' }],
  ],
  adStereo: true,
  fxParam: (kind, type, i) => (type[0] === 114 && i === 0 ? { label: 'DivideType', panel: true, options: [[5, '16th'], [8, '8th'], [11, '4th']], min: 5, max: 11 } : undefined), // it keeps no other
  perf: { later: true, memories: 100, bank2: true, oldBank: true, plugins: 3 },
  relatives: ['yamaha-mu128', 'yamaha-mu100', 'yamaha-mu90', 'yamaha-mu80', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
  identity: [0x1c, 0x04, 0x0a, 0, 0, 1],
});
export default withPlgVh(withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'MU1000'), 'MU1000'), 'MU1000'), 'MU1000'), 'MU1000'), 'MU1000', 64);
export { _test };
