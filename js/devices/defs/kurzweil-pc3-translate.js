// The PC3's translator: kurzweil-vast-translate.js with the PC3's data.
import * as D from './kurzweil-pc3-data.js';
import * as M from './kurzweil-pc3-model.js';
import * as X from './kurzweil-pc3-params.js';
import { vastTranslators } from './kurzweil-vast-translate.js';

export const pc3Translator = vastTranslators({ D, M, X });
