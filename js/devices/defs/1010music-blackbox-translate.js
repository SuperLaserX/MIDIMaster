// 1010music blackbox presets <-> the shared model: 1010music-box-translate.js.
import { FORMAT } from './1010music-blackbox-files.js';
import { PARAMS } from './1010music-blackbox-params.js';
import { boxTranslate } from './1010music-box-translate.js';

export const { waveName, padNote, presetToCommon, findWave, presetFromCommon } = boxTranslate(FORMAT, PARAMS, '1010music-blackbox');
