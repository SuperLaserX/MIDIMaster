// Yamaha PSR-350: its MIDI channels and effects (yamaha-portable.js).
import { portable } from './yamaha-portable.js';
import { PSR350_VOICES } from './yamaha-portable-data.js';

const unit = portable({ name: 'PSR-350', voices: PSR350_VOICES, sound: true, identity: [0x00, 0x44, 0x0d, 0x15] });
export default unit.def;
export const _test = unit;
