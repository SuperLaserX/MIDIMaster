// Yamaha PSR-280: its MIDI channels and effects (yamaha-portable.js) and its Bulk Dump.
import { portable } from './yamaha-portable.js';
import * as bulk from './yamaha-psr280-bulk.js';
import { PSR280_SOUNDS, PSR280_VOICES } from './yamaha-portable-data.js';

const unit = portable({ name: 'PSR-280', voices: PSR280_VOICES, sounds: PSR280_SOUNDS, sound: false, bulk, identity: [0x00, 0x44, 0x2d, 0x14] });
export default unit.def;
export const _test = unit;
