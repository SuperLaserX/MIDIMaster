// Roland FP-30X digital piano: the General MIDI 2 messages it takes (roland-gm2-piano.js), from its MIDI Implementation only.
// Notes: docs/devices/roland-fp30x.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-gm2-piano-data.js';

export default gm2Piano({
  id: 'roland-fp30x', name: 'FP-30X', model: 0x1c,
  tones: [['Piano', D.PIANO_30X], ['E.Piano', D.KEYS_30X], ['Other', D.OTHER_30X]],
  coverage: 'Sets the 16 channels, tuning, effects and drum sounds that the piano takes over MIDI. The piano does not send its settings, and its panel functions have no MIDI messages. Built from Roland\'s MIDI document, not checked on hardware.',
});
