// Korg electribe sampler (2014): a groovebox with 250 patterns of 16 parts that play samples. The editor is korg-e2-def.js,
// shared with the electribe 2; the bytes are in korg-e2-data.js, the samples of its card file in korg-e2-card.js.
import { unitData } from './korg-e2-data.js';
import { e2Def } from './korg-e2-def.js';

export default e2Def(unitData('sampler'), {
  minutes: 25,
  coverage: 'Edits every setting, step, note and motion sequence of the 250 patterns, and the global settings. Its samples go in and out as WAV files through its card file. Checked with its own program in an emulator, not on hardware.',
  midi: ['No MIDI message carries a sample: the page Samples makes the file e2sSample.all for the memory card.'],
});
