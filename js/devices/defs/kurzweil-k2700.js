// Kurzweil K2700 (docs/devices/kurzweil-pc4.md).
import { K2700 as N } from './kurzweil-pc4-names.js';
import { pc4Def } from './kurzweil-pc4-def.js';

export const unit = pc4Def({ UNIT: 'K2700', unitId: 'kurzweil-k2700', N, PRODUCT: 2, RECORDS: 7 });
export default unit.def;
