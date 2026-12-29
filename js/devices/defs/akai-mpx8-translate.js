// Akai MPX8 kits <-> the shared model: akai-mpx-common.js with its eight pads and its ranges.
import { mpxTranslate } from './akai-mpx-common.js';
import { SOUNDS } from './akai-mpx8-data.js';
import * as F from './akai-mpx8-files.js';
import * as P from './akai-mpx8-params.js';

export const { kitToCommon, findSound, kitFromCommon } = mpxTranslate({ F, P, SOUNDS, FAMILY: 'akai-mpx8', max: { vol: 10, pan: 4, tun: 4, groups: 0 } });
