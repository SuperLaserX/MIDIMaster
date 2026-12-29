// Roland GP607 digital piano: the General MIDI 2 messages it takes (roland-gm2-piano.js), from the MIDI Implementation only.
// Notes: docs/devices/roland-fp10.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-lx-piano-data.js';

export default gm2Piano({
  id: 'roland-gp607', name: 'GP607', model: 0x09,
  tones: [['Piano', D.PIANO], ['E.Piano', D.EPIANO], ['Organ', D.ORGAN], ['Strings', D.STRINGS], ['Other', D.OTHER]], kits: D.KITS_LX,
  coverage: 'Sets the 16 channels, tuning, effects and drum sounds that the piano takes over MIDI. The piano does not send its settings, and its panel functions have no MIDI messages. Built from Roland\'s MIDI document, not checked on hardware.',
});
