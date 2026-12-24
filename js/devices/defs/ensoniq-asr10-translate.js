// ASR-10 <-> the shared model: see ensoniq-sampler-translate.js.
import { samplerTranslate } from './ensoniq-sampler-translate.js';
import P from './ensoniq-asr10-params.js';
import * as X from './ensoniq-asr10-effect.js';

export const { TR, initWave, initLayer, initInstrument, initTable } = samplerTranslate({ id: 'ensoniq-asr10', name: 'ASR-10', P, X });
