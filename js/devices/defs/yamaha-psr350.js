// Yamaha PSR-350: its MIDI channels, effects and styles (yamaha-portable.js).
import { portable } from './yamaha-portable.js';
import { PSR350_SOUNDS, PSR350_STYLES, PSR350_VOICES } from './yamaha-portable-data.js';

const unit = portable({ name: 'PSR-350', voices: PSR350_VOICES, sounds: PSR350_SOUNDS, styles: PSR350_STYLES, sound: true, identity: [0x00, 0x44, 0x0d, 0x15] });
export default unit.def;
export const _test = unit;
