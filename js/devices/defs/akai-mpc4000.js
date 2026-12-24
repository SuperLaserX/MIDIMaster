// Akai MPC4000: its sampler half speaks as the Z8 does (akai-z48-common.js). Its sequences do not travel over MIDI.
import { makeDef } from './akai-z48-common.js';

export default makeDef({
  id: 'akai-mpc4000', model: 'MPC4000', mpc: true, os: '1.71',
  setup: [{ name: 'MIDI in-I Destination', value: 'SAMPLER A', where: 'MIDI key, ROUTING page', need: 'everything: set to SEQUENCER, as it comes, it answers nothing.', required: true, more: 'The answers leave by MIDI OUT A. Notes from MIDI IN I then play its sampler, not its sequencer.' }],
});
