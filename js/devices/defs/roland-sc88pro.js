// Roland SC-88Pro Sound Canvas: 32 parts, 64 voices, three tone maps, an insertion effect, patches
// (roland-sc88-common.js, roland-sc88pro-efx.js; docs/devices/roland-sc88pro.md).
import * as T from './roland-sc88pro-data.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { soundCanvas88 } from './roland-sc88-common.js';

// The buttons and pages as the unit's OS and its owner's manual name them.
const SYSTEM_PAGES = '▲ and ▼ (SC-55 MAP, SC-88 MAP) together; ▲ or ▼ for the page', ALL_PAGES = 'ALL, then PART ◀ and ▶ together; ▲ or ▼ for the page';
const unitSetup = [
  { name: 'COMPUTER switch', value: 'MIDI', where: 'On the back', need: 'using the MIDI sockets.', required: true, more: 'Switch the unit off before you move it.' },
  { name: 'MIDI cable', value: 'MIDI IN A', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on MIDI IN B parts A and B change places.' },
  { name: 'Device ID', value: '17', where: ALL_PAGES, need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
  { name: 'OUT/THRU', value: 'OUT', where: SYSTEM_PAGES, need: 'reading from the unit.', required: true, more: 'Counts after the unit is switched off and on.' },
  { name: 'InMode', value: 'Standard', where: SYSTEM_PAGES, need: 'reaching the parts by the names shown here.', more: 'Counts after the unit is switched off and on.' },
  { name: 'Rx Sys.Mode', value: 'On', where: SYSTEM_PAGES, need: 'the System mode button.' },
  { name: 'Rx GS Reset', value: 'On', where: ALL_PAGES, need: 'the GS reset button.' },
  { name: 'Backup', value: 'On', where: SYSTEM_PAGES, need: 'keeping your settings when it is switched off.' },
];

export const SC = soundCanvas88({
  id: 'roland-sc88pro', name: 'SC-88Pro', tables: T, data: T.UNIT, kits: T.KITS, identity: T.UNIT.identity, unitSetup, kitClearsDelay: true,
  pro: { EFFECTS: T.EFFECTS, EFX_TEXTS: T.EFX_TEXTS, PATCHES: T.PATCHES, USER_EFFECTS: fromBase64(T.USER_EFFECTS), USER_PATCHES: fromBase64(T.USER_PATCHES) },
});
export default SC.def;
