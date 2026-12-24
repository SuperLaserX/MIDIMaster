// Roland SC-88 Sound Canvas: 32 parts, 64 voices (roland-sc88-common.js; docs/devices/roland-sc88.md).
import * as T from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';

export const SC = soundCanvas88({
  id: 'roland-sc88', name: 'SC-88', tables: T, data: T.UNITS.sc88, kits: T.KITS.sc88,
});
export default SC.def;
