// Kawai XS-1 synthesizer module (1990), from its owner's manual only (docs/devices/kawai-spectra.md): the Spectra KC10 without keys, rhythm and chorus.
import { spectra } from './kawai-spectra.js';
import { XS1_PRESETS, XS1_WAVES, spectraLists } from './kawai-spectra-data.js';

export default spectra({
  id: 'kawai-xs1', unit: 'XS-1', lists: spectraLists({ WAVES: XS1_WAVES, PRESETS: XS1_PRESETS, xs1: true }),
  own: {
    coverage: 'Reads, edits and stores the 32 user singles, the 16 multis and the drum keys of the XS-1. Made from its manual, not checked on a unit. The SYSTEM settings have no MIDI message.',
    unitSetup: [
      { name: 'RECEIVE EXCLUSIVE (4-7)', value: '1 (on)', where: 'SYS, then MIDI RCV until 4-7', need: 'everything this editor reads and sends.', required: true },
      { name: 'RECEIVE CHANNEL (4-1)', value: 'the device ID set here, plus 1', where: 'SYS, then MIDI RCV until 4-1', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 0 is channel 1. The unit has no channel 10 here.' },
      { name: 'RECEIVE PROGRAM CHANGE (4-3)', value: '1 (NORMAL)', where: 'SYS, then MIDI RCV until 4-3', need: 'the sound you select here to play there.', required: true },
      { name: 'DRUM SECTION RECEIVE CHANNEL (6-2)', value: '10', where: 'DRUM until 6-2', need: 'hearing the drum keys from this editor.' },
    ],
    midiNotes: ['Program changes 0 to 63 choose a preset single, 64 to 95 one of yours, 96 to 111 a multi.', 'The drum section plays notes 36 to 67 on its own channel (6-2).', 'Volume is controller 7. The bend range (0 to 7 semitones) is RPN 0 with data entry.'],
  },
});
