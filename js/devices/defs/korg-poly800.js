// Korg Poly-800 (1983) with Korg's MIDI dump kit (MDK), the only one that sends and takes its memory over MIDI: the plain Poly-800 has notes, program
// changes and clock, and no system exclusive messages at all. Everything is in korg-poly800-def.js; docs/devices/korg-poly800.md.
import { poly800Def } from './korg-poly800-def.js';
import { MODELS } from './korg-poly800-params.js';

export default poly800Def(MODELS.mdk, {
  coverage: 'Reads and stores the 64 programs and the 256-place sequence. It needs the MIDI dump kit (MDK) from Korg: a plain Poly-800 has no SysEx, so it saves its memory to tape only.',
  noAnswer: 'Only a Poly-800 with the MIDI dump kit (MDK) answers. Check both MIDI cables.',
  settingsNote: 'Program change and the clock are not in the memory: set them on the unit.',
  unitPlays: 'The Poly-800 plays the sequence in its memory. It follows Start, Stop and the tempo here with setting 88 at 2 (external clock). The unit goes back to 1 at power on.',
  unitSetup: [
    { name: 'MIDI dump kit (MDK)', where: 'Inside the unit: a program chip from Korg', value: 'fitted', required: true, need: 'everything but playing notes.', more: 'A Poly-800 without it does not answer: it has no SysEx messages.' },
    { name: 'Setting 87, program change', where: 'PROG/PARA, then 8 and 7, then UP', value: '1, after every power on', required: true, need: 'playing programs from here.', more: 'The unit forgets this at power off.' },
    { name: 'Program number display', where: 'PROG/PARA key, after setting 87', value: 'The PARAMETER display shows P', required: true, need: 'playing programs from here.', more: 'While it shows a setting, the unit ignores program changes. Reading and storing work all the same.' },
    { name: 'Setting 86, MIDI channel', where: 'PROG/PARA, then 8 and 6, then UP or DOWN', value: 'the channel selected here', need: 'playing it from here.', more: 'After power on the unit takes all channels, until this setting is shown. Memory dumps have no channel.' },
  ],
  midiNotes: [
    'The memory dump has no channel. The WRITE switches on the rear panel do not stop it.',
    'The unit plays notes 36-84 and moves others by octaves. It has no velocity.',
    'The sequencer sends on MIDI channel 2.',
    'While a dump comes in, do not play: a pause of 0.3 seconds or any other message ends it, and the memory stays half written.',
  ],
});
