// Demo mode: a Q or Q+ (rack, no memory card) in memory, answering as its own program does (tests/waldorf-q-emu.test.js).

import { simulate as unit, demoSound } from './waldorf-microq-sim.js';
import { soundToQ } from './waldorf-q-convert.js';

export const simulate = (X, plus) => unit({ X, sound: (n) => soundToQ(demoSound(n)), version: '3.54', status: 2, heard: () => true, identity: plus, copies: true });
