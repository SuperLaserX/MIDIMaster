// Yamaha A3000: new samples, banks and programs, and its waves as WAV files. No DOM. docs/devices/yamaha-a3000.md. Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-sound.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { upgrade, MAX_RATE, RATES, TAIL, int16, isStereo, lengthsMatch, loopOf, newBank, newProgram, newSample, newSystem, newWave, readSide, sampleToWav, sideNames, sideOf, soundToSample, wavToSample, waveNames, wordsIn, wordsOf } = make(A3000);
