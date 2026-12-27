// Every known wave group and drum instrument group of the ZEN-Core instruments; a model offers those of its options
// (zencore-layout.js: waves, insts).
import { WAVES as COMMON_WAVES, INSTS as COMMON_INSTS } from './zencore-waves.js';
import { FANTOM_WAVES, FANTOM_INSTS } from './zencore-waves-fantom.js';
import { WAVES_48, INSTS_5 } from './roland-juno-d6-data.js';

/** Wave group -> names; the wave number counts from 1 (0: OFF). */
export const WAVES = { ...COMMON_WAVES, ...FANTOM_WAVES, 48: WAVES_48 };
/** Drum instrument group -> names; the number counts from 0 (Off). */
export const INSTS = { ...COMMON_INSTS, ...FANTOM_INSTS, 5: INSTS_5 };
