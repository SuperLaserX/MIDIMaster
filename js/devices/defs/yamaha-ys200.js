// Yamaha YS200 (keyboard, 1988): voices, effect, MULTI mode, settings and songs. Everything is in yamaha-ys200-base.js
// (its operating system is the TQ5's too); docs/devices/yamaha-ys200.md. The YS100 (no sequencer) and the B200 (with
// speakers) run the same system.

import { buildYS } from './yamaha-ys200-base.js';

export default buildYS({
  id: 'yamaha-ys200', name: 'YS200', deviceIds: ['yamaha-tq5'], songRequest: true,
  songKeys: 'PLAY SONG', synthKey: 'the synthesizer button',
  coverage: 'Edits the YS200\'s voices (all four operators, controllers and the effect), the eight parts of MULTI mode, its MIDI settings and the song selected in its sequencer. Reads and stores the 100 user voices one by one, and card voices. Also for the B200 and, without songs, the YS100. The rhythm machine and card files stay on the unit.',
  unitSetup: [
    { name: 'Receive and Transmit channel', value: 'same as MIDI channel here', where: 'JOB, MIDI: "MIDI) CHANNEL"', need: 'everything this editor reads and sends.', required: true, more: 'Transmit "off": the YS200 answers no request.' },
    { name: 'Synthesizer side', value: 'not in the sequencer', where: 'the synthesizer button', need: 'everything but sending a song.', required: true, more: 'In its sequencer the YS200 ignores the editor.' },
    { name: 'MIDI BULK In', value: 'Waiting!', where: 'PLAY SONG, JOB, Card: MIDI BULK In [yes] twice', need: 'sending a song.', when: 'Send on the Song page' },
  ],
});
