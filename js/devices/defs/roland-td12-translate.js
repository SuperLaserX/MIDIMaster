// Roland TD-12: its kits and percussion sets for the Head Library. See roland-td-translate.js.
import * as D from './roland-td12-data.js';
import M from './roland-td12-model.js';
import * as D20 from './roland-td20-data.js';
import M20 from './roland-td20-model.js';
import { tdTranslate } from './roland-td-translate.js';

export const { kitToCommon, kitFromCommon, percToCommon, percFromCommon } = tdTranslate('roland-td12', M, D, () => [{ D: D20, M: M20 }]);
