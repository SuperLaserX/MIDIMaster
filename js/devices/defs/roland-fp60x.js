// Roland FP-60X digital piano: the General MIDI 2 messages it takes (roland-gm2-piano.js), from its MIDI Implementation only.
// Notes: docs/devices/roland-fp30x.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-gm2-piano-data.js';

export default gm2Piano({
  id: 'roland-fp60x', name: 'FP-60X', model: 0x1b, reverb: false,
  tones: [['Piano', D.PIANO_60X], ['E.Piano', D.KEYS_90X], ['Organ', D.ORGAN_90X], ['Strings', D.PADS_90X], ['Synth', D.SYNTH_90X]],
  coverage: 'Sets the 16 channels, tuning, effects and drum sounds that the piano takes over MIDI. The piano does not send its settings, and its panel functions have no MIDI messages. Built from Roland\'s MIDI document, not checked on hardware.',
});
