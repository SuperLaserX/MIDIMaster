// Roland Classic C-50 digital harpsichord: the same MIDI Implementation as the C-20 (roland-c20.js, docs/devices/roland-small-piano.md).
import { harpsichord } from './roland-c20.js';

const C50 = harpsichord({ id: 'roland-c50', name: 'C-50' });
export const _test = C50._test;
export default C50.def;
