// Roland HP-245 digital piano: the same MIDI Implementation as the HP-330 (roland-hp330.js, docs/devices/roland-small-piano.md).
import { hp } from './roland-hp330.js';

const PIANO = hp({ id: 'roland-hp245', name: 'HP-245', revision: 0 });
export const _test = PIANO._test;
export default PIANO.def;
