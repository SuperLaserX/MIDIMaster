// Roland TD-20: its kits and percussion sets for the Head Library. See roland-td-translate.js.
import * as D from './roland-td20-data.js';
import M from './roland-td20-model.js';
import * as D12 from './roland-td12-data.js';
import M12 from './roland-td12-model.js';
import { tdTranslate } from './roland-td-translate.js';

export const { instForNote, kitToCommon, kitFromCommon, percToCommon, percFromCommon } = tdTranslate('roland-td20', M, D, () => [{ D: D12, M: M12 }]);
