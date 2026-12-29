// Korg Poly-800 II (1985). Everything is in korg-poly800-def.js; docs/devices/korg-poly800.md.
import { poly800Def } from './korg-poly800-def.js';
import { MODELS } from './korg-poly800-params.js';

export default poly800Def(MODELS.ii, {
  coverage: 'Reads and stores the 64 programs, with its digital delay and equalizer, and the 1000-place sequence.',
  noAnswer: 'Check both MIDI cables: it answers in every mode.',
  unitPlays: 'The Poly-800 II plays the sequence in its memory. It follows Start, Stop and the tempo here with Sequencer Clock at EXT (Settings page).',
  unitSetup: [
    { name: 'Program number display', where: 'PROG/PARA key', value: 'The PARAMETER display shows P', required: true, need: 'playing programs from here.', more: 'While it shows a setting, the unit ignores program changes. Reading and storing work all the same.' },
    { name: 'Setting 88, program change', where: 'PROG/PARA, then 8 and 8, then UP', value: '1', required: true, need: 'playing programs from here.', more: 'The unit keeps it. It is also on the Settings page of the editor.' },
    { name: 'Setting 87, MIDI channel', where: 'PROG/PARA, then 8 and 7, then UP or DOWN', value: 'the channel selected here', need: 'playing it from here.', more: 'After power on the unit takes all channels, until this setting is shown. Memory dumps have no channel.' },
  ],
  midiNotes: [
    'The memory dump has no channel. The WRITE switches on the rear panel do not stop it.',
    'The unit plays notes 36-84 and moves others by octaves. It has no velocity.',
    'CC 1 is the DCO modulation, CC 2 the VCF modulation. CC 124 lets it play its own channel only, CC 125 all channels.',
    'The sequencer sends on MIDI channel 2.',
    'While a dump comes in, do not play: a pause of 0.3 seconds or any other message ends it, and the memory stays half written.',
  ],
});
