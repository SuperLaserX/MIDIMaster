// Roland KF-10 digital piano: the General MIDI 2 messages it takes (roland-gm2-piano.js), from the MIDI Implementation only.
// Notes: docs/devices/roland-fp10.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-lx-piano-data.js';

export default gm2Piano({
  id: 'roland-kf10', name: 'KF-10', model: 0x08,
  tones: [['Tone', D.KF10]], kits: [], gm2: [],
  coverage: 'Sets the 16 channels, tuning and effects that the piano takes over MIDI. The piano does not send its settings, and its panel functions have no MIDI messages. Built from Roland\'s MIDI document, not checked on hardware.',
});
