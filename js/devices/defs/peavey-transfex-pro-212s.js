// Peavey TransFex Pro 212S (also TransFex Pro), guitar amp with a digital effects chain: editor by MIDI, built from the owner's manual, not checked on a unit.
// See docs/devices/peavey-transfex-pro-212s.md.
import { makeFex } from './peavey-fex-common.js';

const kit = makeFex({
  kind: '212s', UNIT: 'TransFex Pro 212S', FAMILY: 'peavey-transfex',
  note: 'Changes play at once and are not stored. Store keeps them. The amp does not tell when you turn a knob: read again.',
  unitSetup: [{ name: 'RC and TC on the MIDI menu', value: 'The channel of the editor, both', where: 'Press Global until the display shows [MIDI]. Then choose RC and TC', need: 'reading and editing.', required: true }, { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true }],
  coverage: 'Edits the effects chain, every setting of the 26 effects, the levels, the 8 controllers and the name. Stores the 128 user presets with a copy of what they replace. Built from the owner\'s manual, not checked on a unit. The manual does not print the numbers of some values: their help says so. The global settings and the program list have no edit messages.',
  midiNotes: [
    'SysEx F0 00 00 1B 09 05 00 <channel> <command> ... F7. Values go as two nibbles, the high one first.', '10 <effect> <setting> <value>: one setting of what plays. A value of two bytes continues with 00 and the second byte. 11 <place>: stores what plays as a user preset.',
    '00 <place>: ask for a user preset. 0E: ask for what plays. 06: ask for the program list.', 'Program change plays a program; controllers 0 and 32 choose bank A, B or C (cartridge) for the next one. A program calls a user, factory or cartridge preset.', 'Controller 7 is the volume when it is on in the volume menu.',
  ],
});
export const def = kit.def, simulate = kit.simulate;
export default def;
export const _test = kit;
