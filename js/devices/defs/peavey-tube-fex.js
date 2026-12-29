// Peavey Tube Fex, guitar preamp with tubes and a digital effects chain: live editor by MIDI, built from the owner's manual, not checked on a unit.
// No store and no dumps back: the manual contradicts itself about the form of a preset. See docs/devices/peavey-tube-fex.md.
import { makeFex } from './peavey-fex-common.js';

const kit = makeFex({
  kind: 'tube', UNIT: 'Tube Fex', FAMILY: 'peavey-transfex',
  note: 'Live edit with the messages of the TransFex Pro 212S: that the Tube Fex takes them is assumed. The editor reads only the name, the chain and the levels. The other cards show starting values, not those of the unit: Send makes both equal. Store on the unit.',
  unitSetup: [{ name: 'RC and TC on the MIDI menu', value: 'The channel of the editor, both', where: 'Press Global until the display shows [MIDI]. Then choose RC and TC', need: 'reading and editing.', required: true }, { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true }],
  coverage: 'Live edit of the effects chain, the settings of the 24 effects, the levels, the 8 controllers and the name. Built from the owner\'s manual, not checked on a unit. The page of the edit message is missing in the manual that we have: the editor assumes that it is the message of the TransFex Pro 212S. It reads only the name, the chain and the levels, and does not store, because the manual contradicts itself about the form of a preset.',
  midiNotes: [
    'SysEx F0 00 00 1B 09 05 00 <channel> <command> ... F7. Values go as two nibbles, the high one first.', '10 <effect> <setting> <value>: one setting of what plays (assumed: as on the TransFex Pro 212S).', '0E: ask for what plays. The editor uses its first 28 bytes: name, chain and levels.',
    'Program change plays a program; controllers 0 and 32 choose bank A, B or C (cartridge) for the next one.', 'The editor never sends the store message (11) or a preset dump to this unit.',
  ],
});
export const def = kit.def, simulate = kit.simulate;
export default def;
export const _test = kit;
