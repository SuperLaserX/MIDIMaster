// Roland SC-D70 Sound Canvas Digital: the SC-8820's sound generator in a USB audio interface
// (roland-sc88-common.js, roland-sc88pro-efx.js; docs/devices/roland-scd70.md).
import * as T from './roland-scd70-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';

const unitSetup = [
  { name: 'MIDI mode', value: 'on', where: 'Hold the INST LEVEL / PREVIEW knob in while switching the unit on', need: 'using the MIDI sockets.', required: true, more: 'Needed at every start. Switched on normally, the unit is in USB mode: MIDI IN then goes to the computer, not to the sounds. Use the USB port in that mode.' },
];

export const SC = soundCanvas88({
  id: 'roland-scd70', name: 'SC-D70', groups: 2, whole: true, tables: T, data: T.UNIT, kits: T.KITS, identity: T.UNIT.identity, kitClearsDelay: true, unitSetup,
  ownMap: 'SC-8820', mapButton: false, noDisplay: true, oneOutput: true, forgets: true,
  inputHelp: 'A is MIDI IN, or the first USB port. B is the second USB port.',
  partsNote: 'MIDI IN plays parts A01-A16. B01-B16 have an input of their own over USB only; with MIDI input A they play from MIDI IN too.',
  pro: { inputKeepsKit: true, EFFECTS: T.EFFECTS, EFX_TEXTS: T.EFX_TEXTS },
});
export default SC.def;
