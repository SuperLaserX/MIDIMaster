// Korg electribe (electribe 2, 2014): a groovebox with 250 patterns of 16 synth parts. The editor is korg-e2-def.js, shared
// with the electribe sampler; the bytes are in korg-e2-data.js.
import { unitData } from './korg-e2-data.js';
import { e2Def } from './korg-e2-def.js';

export default e2Def(unitData('synth'), {
  minutes: 25,
  coverage: 'Edits every setting, step, note and motion sequence of the 250 patterns, and the global settings. Opens and saves its pattern files. Checked with its own program in an emulator, not on hardware.',
  midi: [],
});
