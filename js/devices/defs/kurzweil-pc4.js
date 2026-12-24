// Kurzweil PC4 (docs/devices/kurzweil-pc4.md).
import { PC4 as N } from './kurzweil-pc4-names.js';
import { pc4Def } from './kurzweil-pc4-def.js';

export const unit = pc4Def({ UNIT: 'PC4', unitId: 'kurzweil-pc4', N, PRODUCT: 1, RECORDS: 6 });
export default unit.def;
