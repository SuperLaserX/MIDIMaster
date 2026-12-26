// The samples of the S-50 over MIDI: those of the S-550 (roland-s550-wav.js) with its addresses and its one block of memory.
import { makeWav } from './roland-s550-wav.js';
import * as D from './roland-s50-data.js';

export const { readSide, readWords, writeWords, sampleActions } = makeWav(D);
