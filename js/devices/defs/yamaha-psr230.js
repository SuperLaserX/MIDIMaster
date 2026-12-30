// Yamaha PSR-230 (the PSR-220 has the same manual): its MIDI channels, reverb and tuning (yamaha-portable.js).
import { portable } from './yamaha-portable.js';
import { PSR230_PANEL, PSR280_VOICES } from './yamaha-portable-data.js';

// the General MIDI voices have the names of the PSR-280's list; one is another
const GM = [...PSR280_VOICES.split('|').filter((t) => /^0\.\d+~/.test(t)).map((t) => t.replace('Tango Accordion', 'Bandoneon')), '127.0.0~Standard Kit'].join('|');
const unit = portable({ name: 'PSR-230', voices: GM, panel: PSR230_PANEL });
export default unit.def;
export const _test = unit;
