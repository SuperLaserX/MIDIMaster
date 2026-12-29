// Akai MPX16 kits <-> the shared model: akai-mpx-common.js with its sixteen pads and its ranges.
import { mpxTranslate } from './akai-mpx-common.js';
import { SOUNDS } from './akai-mpx16-data.js';
import * as F from './akai-mpx16-files.js';
import * as P from './akai-mpx16-params.js';

export const { kitToCommon, findSound, kitFromCommon } = mpxTranslate({ F, P, SOUNDS, FAMILY: 'akai-mpx16', max: { vol: 100, pan: 50, tun: 12, groups: 16 } });
