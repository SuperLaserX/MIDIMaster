// Dexibell Vivo S7 (and S3), from its MIDI implementation 1.02, tone list and owner's manual. How it works: dexibell-common.js.
import { dexibell, tones } from './dexibell-common.js';
import { S7 } from './dexibell-tones.js';
export default dexibell({ name: 'Vivo S7', parts: [['main', 'Main', 0], ['lower', 'Lower', 1], ['coupled', 'Coupled', 2]], sounds: tones(S7), memories: 9 });
