// Dexibell Combo J7, from its MIDI implementation 1.02, tone list and owner's manual. How it works: dexibell-common.js.
import { dexibell, tones } from './dexibell-common.js';
import { J7 } from './dexibell-tones.js';
export default dexibell({ name: 'Combo J7', parts: [['upper', 'Upper', 0], ['coupled', 'Coupled', 1], ['lower', 'Lower', 2], ['pedal', 'Pedal', 3]], sounds: tones(J7), memories: 6, bars: 'Upper drawbars', vibratoParts: true });
