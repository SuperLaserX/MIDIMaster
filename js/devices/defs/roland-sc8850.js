// Roland SC-8850 Sound Canvas: 64 parts in four groups, 128 voices, four tone maps, an insertion effect
// (roland-sc88-common.js, roland-sc88pro-efx.js, what is not in its manual: roland-sc8850-hidden.js; docs/devices/roland-sc8850.md).
import * as T from './roland-sc8850-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';
import { addHidden } from './roland-sc8850-hidden.js';

// Each of these was changed in the unit's own OS (emulator): without it the unit does not answer, or another group of parts does.
const unitSetup = [
  { name: 'COMPUTER switch', value: 'MIDI', where: 'On the back', need: 'using the MIDI sockets.', required: true, more: 'Set it to USB to use the USB socket: groups C and D can only be played there. Switch the unit off before you move it.' },
  { name: 'MIDI cable', value: 'MIDI IN 1', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 64 parts are edited over this one input; on MIDI IN 2 groups A and B change places. Over USB, select the first port.' },
  { name: 'Device ID', value: '17', where: 'PART ◀ and ▶ together (ALL), then EDIT, F1 (EDIT)', need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
];

export const SC = soundCanvas88({
  id: 'roland-sc8850', name: 'SC-8850', groups: 4, tables: T, data: T.UNIT, kits: T.KITS, identity: T.UNIT.identity, kitClearsDelay: true, unitSetup,
  pro: { inputKeepsKit: true, EFFECTS: T.EFFECTS, EFX_TEXTS: T.EFX_TEXTS },
});
addHidden(SC);
SC.def.coverage += ' The page More part settings sets values that are not in the manual.';
export default SC.def;
