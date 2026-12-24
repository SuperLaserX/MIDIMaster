// Roland SC-8820 Sound Canvas: the SC-8850 with 32 parts in two groups, 64 voices, one MIDI IN and no display
// (roland-sc88-common.js, roland-sc88pro-efx.js; docs/devices/roland-sc8820.md).
import * as T from './roland-sc8820-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';

// The switch was changed in the unit's own OS (emulator): elsewhere than on MIDI it does not listen to the MIDI socket.
const unitSetup = [
  { name: 'COMPUTER switch', value: 'MIDI', where: 'On the back', need: 'using the MIDI sockets.', required: true, more: 'Set it to USB to use the USB socket: group B can only be played there. Switch the unit off before you move it. Without the AC adaptor the unit always uses USB.' },
];

export const SC = soundCanvas88({
  id: 'roland-sc8820', name: 'SC-8820', groups: 2, whole: true, tables: T, data: T.UNIT, kits: T.KITS, identity: T.UNIT.identity, kitClearsDelay: true, unitSetup,
  ownMap: 'SC-8820', mapButton: 'the INST MAP button', noDisplay: true, oneOutput: true, forgets: true,
  inputHelp: 'A is MIDI IN, or the first USB port. B is the second USB port.',
  partsNote: 'MIDI IN plays parts A01-A16. B01-B16 have an input of their own over USB only; with MIDI input A they play from MIDI IN too.',
  pro: { inputKeepsKit: true, EFFECTS: T.EFFECTS, EFX_TEXTS: T.EFX_TEXTS },
});
export default SC.def;
