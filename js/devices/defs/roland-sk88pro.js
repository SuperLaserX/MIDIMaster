// Roland SK-88Pro: the SC-88Pro with a keyboard of 37 keys. The same memory, addresses, tones, kits and effects
// (roland-sc88-common.js, roland-sc88pro-data.js; docs/devices/roland-sk88pro.md); three preset patches have other names.
import * as T from './roland-sc88pro-data.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { soundCanvas88 } from './roland-sc88-common.js';

// Buttons and pages as the unit's OS and its owner's manual name them.
const UTIL = 'UTIL; ▲ or ▼ for the page, INSTRUMENT ◀ or ▶ for the value', ALL_PAGES = 'ALL, then EDIT; ▲ or ▼ for the page, INSTRUMENT ◀ or ▶ for the value';
const unitSetup = [
  { name: 'COMPUTER switch', value: 'MIDI', where: 'On the left side', need: 'using the MIDI sockets.', required: true, more: 'Switch the unit off before you move it.' },
  { name: 'MIDI cable', value: 'MIDI IN A', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on MIDI IN B parts A and B change places.' },
  { name: 'Device ID', value: '17', where: ALL_PAGES, need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
  { name: 'OUT/THRU', value: 'OUT', where: UTIL, need: 'reading from the unit.', required: true, more: 'Counts after the unit is switched off and on.' },
  { name: 'InMode', value: 'Standard', where: UTIL, need: 'reaching the parts by the names shown here.', more: 'Counts after the unit is switched off and on.' },
  { name: 'Rx Sys.Mode', value: 'On', where: UTIL, need: 'the System mode button.' },
  { name: 'Rx GS Reset', value: 'On', where: ALL_PAGES, need: 'the GS reset button.' },
  { name: 'Backup', value: 'On', where: UTIL, need: 'keeping your settings when it is switched off.' },
];
const NAMED = { 69: '070 WAH WAH LEAD', 71: '072 SILKY LEAD', 119: '120 TECHNO VOICE' };

/** Names of the 128 preset patches. */
export const PATCHES = T.PATCHES.map((n, i) => NAMED[i] ?? n);

export const SC = soundCanvas88({
  id: 'roland-sk88pro', name: 'SK-88Pro', tables: T, data: { ...T.UNIT, ident: 'GS-64 VER=3.00  SK-88Pro' }, kits: T.KITS, identity: [0x41, 0x42, 0x00, 0x00, 0x04, 0x03, 0x01, 0x00, 0x00], unitSetup, kitClearsDelay: true,
  pro: { inputKeepsKit: true, EFFECTS: T.EFFECTS, EFX_TEXTS: T.EFX_TEXTS, PATCHES, USER_EFFECTS: fromBase64(T.USER_EFFECTS), USER_PATCHES: fromBase64(T.USER_PATCHES) },
});
export default SC.def;
