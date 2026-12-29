// Novation Circuit Tracks (docs/devices/novation-circuit.md): the Circuit's editor with its product number, audio inputs and own channels.
import { circuit } from './novation-circuit-common.js';

export default circuit({
  id: 'novation-circuit-tracks', name: 'Circuit Tracks', product: 0x64, tracks: true,
  unitSetup: [
    { name: 'USB', value: 'connected', need: 'reading patches.', required: true, more: 'The Circuit Tracks takes SysEx on MIDI In too, but it answers on USB only.' },
    { name: 'MIDI CC Rx, Program Change Rx', value: 'On', where: 'Hold Shift and press Save: pads 27 and 29. Press {play} Play to leave', need: 'changes of single values and reading stored patches.', more: 'Both are on when the unit leaves the factory.' },
    { name: 'MIDI channels', value: 'Synth 1: 1, Synth 2: 2, Drums: 10', where: 'Hold Shift and press Save, press the track, then a pad of the top two rows', need: 'changes of single values.', more: 'Other channels: set them in the editor too, with MIDI channels.' },
  ],
});
