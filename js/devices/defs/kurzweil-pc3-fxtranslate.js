// The PC3's translator: kurzweil-vast-fxtranslate.js with the PC3's data.
import { FX, FX_TEXTS } from './kurzweil-pc3-fx.js';
import * as M from './kurzweil-pc3-model.js';
import * as X from './kurzweil-pc3-params.js';
import { vastFxTranslators } from './kurzweil-vast-fxtranslate.js';

export const pc3FxTranslator = vastFxTranslators({ FX, FX_TEXTS, M, X });
