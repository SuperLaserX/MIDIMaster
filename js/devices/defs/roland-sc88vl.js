// Roland SC-88VL Sound Canvas: 32 parts, 64 voices (roland-sc88-common.js; docs/devices/roland-sc88.md).
import * as T from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';

export const SC = soundCanvas88({
  id: 'roland-sc88vl', name: 'SC-88VL', tables: T, data: T.UNITS.sc88vl, kits: T.KITS.sc88vl, kitClearsDelay: true, identity: [0x41, 0x42, 0x00, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00],
});
export default SC.def;
