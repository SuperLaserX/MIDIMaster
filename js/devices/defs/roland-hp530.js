// Roland HP-530 digital piano: the same MIDI Implementation as the HP-330 (roland-hp330.js, docs/devices/roland-small-piano.md).
import { hp } from './roland-hp330.js';

const PIANO = hp({ id: 'roland-hp530', name: 'HP-530', revision: 1 });
export const _test = PIANO._test;
export default PIANO.def;
