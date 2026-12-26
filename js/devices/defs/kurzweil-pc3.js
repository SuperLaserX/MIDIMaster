// Kurzweil PC3 (PC3, PC3X), OS 2.21 (docs/devices/kurzweil-pc3.md).
import { PC3 as X } from './kurzweil-pc3-params.js';
import { pc3Def } from './kurzweil-pc3-def.js';

export const unit = pc3Def({ UNIT: 'PC3', unitId: 'kurzweil-pc3', X });
export default unit.def;
