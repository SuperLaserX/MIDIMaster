// Akai S1100: the S1000 with effects, outputs that can be scaled, and a panel that can be worked over MIDI.
import { makeDef } from './akai-s1000-common.js';
import { screenPage } from './akai-s1100-screen.js';
export default makeDef({ id: 'akai-s1100', model: 'S1100', kind: true, pages: screenPage });
