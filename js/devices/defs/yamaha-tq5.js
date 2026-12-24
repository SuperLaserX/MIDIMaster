// Yamaha TQ5 (sound module with sequencer, 1988): the YS200's operating system with a clock and without the request for a
// song's setup. Everything is in yamaha-ys200-base.js; docs/devices/yamaha-tq5.md.

import { buildYS } from './yamaha-ys200-base.js';

export default buildYS({
  id: 'yamaha-tq5', name: 'TQ5', deviceIds: ['yamaha-ys200'], songRequest: false,
  songKeys: 'the sequencer button', synthKey: 'the synthesizer button',
  coverage: 'Edits the TQ5\'s voices, the eight parts of MULTI mode, its MIDI settings and the song selected in its sequencer. Reads and stores the 100 user voices one by one, and card voices. Not covered: the clock, card files. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Receive and Transmit channel', value: 'same as MIDI channel here', where: 'JOB, MIDI: "MIDI) CHANNEL"', need: 'everything this editor reads and sends.', required: true, more: 'Transmit "off": the TQ5 answers no request.' },
    { name: 'Synthesizer side', value: 'not in the sequencer', where: 'the synthesizer button', need: 'everything but sending a song.', required: true, more: 'In its sequencer the TQ5 ignores the editor.' },
    { name: 'MIDI BULK In', value: 'Waiting!', where: 'the sequencer, JOB, Card: MIDI BULK In [yes] twice', need: 'sending a song.', when: 'Send on the Song page' },
  ],
});
