// Yamaha QY100: Head Library translators, the shared XG ones (yamaha-xg-translate.js).

import * as X from './yamaha-qy100-xg.js';
import { xgTranslator } from './yamaha-xg-translate.js';

export const { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, effectsToCommon, effectsFromCommon } = xgTranslator({ X, family: 'yamaha-qy100', name: 'QY100' });
