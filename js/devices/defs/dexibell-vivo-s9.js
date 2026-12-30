// Dexibell Vivo S9, from its MIDI implementation, tone list and owner's manual. How it works: dexibell-common.js.
import { dexibell, tones } from './dexibell-common.js';
import { S9 } from './dexibell-tones.js';
export default dexibell({ name: 'Vivo S9', parts: [['main', 'Main', 0], ['coupled', 'Coupled', 1], ['lower', 'Lower', 2], ['pedal', 'Pedal', 3]], sounds: tones(S9), memories: 9, bars: 'Main drawbars' });
