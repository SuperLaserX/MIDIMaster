// Korg EX-800 (1984): the Poly-800 without keys, with the memory dump built in. Everything is in korg-poly800-def.js; docs/devices/korg-poly800.md.
import { poly800Def } from './korg-poly800-def.js';
import { MODELS } from './korg-poly800-params.js';

export default poly800Def(MODELS.ex, {
  coverage: 'Reads and stores the 64 programs and the 256-place sequence.',
  noAnswer: 'Check both MIDI cables: it answers in every mode.',
  settingsNote: 'Program change and the clock are not in the memory: set them on the unit.',
  unitPlays: 'The EX-800 plays the sequence in its memory. It follows Start, Stop and the tempo here with setting 88 at 2 (external clock). The unit goes back to 1 at power on.',
  unitSetup: [
    { name: 'Setting 86, program change', where: 'PROG/PARA, then 8 and 6, then UP', value: '1, after every power on', required: true, need: 'playing programs from here.', more: 'The unit forgets this at power off.' },
    { name: 'Program number display', where: 'PROG/PARA key, after setting 86', value: 'The PARAMETER display shows P', required: true, need: 'playing programs from here.', more: 'While it shows a setting, the unit ignores program changes. Reading and storing work all the same.' },
    { name: 'Setting 85, MIDI channel', where: 'PROG/PARA, then 8 and 5, then UP or DOWN', value: 'the channel selected here', need: 'playing it from here.', more: 'After power on the unit takes all channels, until this setting is shown. Memory dumps have no channel.' },
  ],
  midiNotes: [
    'The memory dump has no channel. The WRITE switches on the unit do not stop it.',
    'The unit plays notes 36-96 and moves others by octaves. It has no velocity.',
    'CC 1 is the DCO modulation, CC 2 the VCF modulation, CC 7 the volume. CC 124 lets it play its own channel only, CC 125 all channels.',
    'The unit sends nothing but its memory: no notes from its sequencer.',
    'While a dump comes in, do not play: a pause of 0.3 seconds or any other message ends it, and the memory stays half written.',
  ],
});
