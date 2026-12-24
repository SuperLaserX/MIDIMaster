// The effect records of the ASR-10 (OS 3.53): ensoniq-sampler-effect.js with the value texts of its ROM.
import { effectRecords } from './ensoniq-sampler-effect.js';
import { LISTS } from './ensoniq-asr10-data.js';
import { to99, signed99 } from './ensoniq-asr10-params.js';

export const { EFFECT_MAX, FIELDS, isEffect, effectName, sizeOf, fieldsOf, read, write, moved, effectParams, packed, held8, unpacked } = effectRecords({ lists: LISTS, to99, signed99 });
