// Kurzweil K2088 (docs/devices/kurzweil-pc4.md).
import { K2088 as N } from './kurzweil-pc4-names.js';
import { pc4Def } from './kurzweil-pc4-def.js';

export const unit = pc4Def({ UNIT: 'K2088', unitId: 'kurzweil-k2088', N, PRODUCT: 7, RECORDS: 9 });
export default unit.def;
