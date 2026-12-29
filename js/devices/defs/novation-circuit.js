// Novation Circuit (docs/devices/novation-circuit.md): novation-circuit-common.js with its product number and its fixed channels.
import { circuit } from './novation-circuit-common.js';

export default circuit({
  id: 'novation-circuit', name: 'Circuit', product: 0x60,
  unitSetup: [
    { name: 'USB', value: 'connected', need: 'reading patches.', required: true, more: 'The Circuit takes SysEx on MIDI In too, but it answers on USB only.' },
    { name: 'MIDI CC Rx, Program Change Rx', value: 'On', where: 'Hold Shift while you switch the unit on: pads 27 and 29. Press {play} Play to leave', need: 'changes of single values and reading stored patches.', more: 'Both are on when the unit leaves the factory. Switch off at the power switch, so that the unit keeps the setting.' },
  ],
});
