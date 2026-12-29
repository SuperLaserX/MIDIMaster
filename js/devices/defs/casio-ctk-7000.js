// Casio CTK-7000 and WK-7500 (casio-ctk.js; docs/devices/casio-ctk-6000.md).
import { makeCtk } from './casio-ctk.js';
export default makeCtk({ unit: 'CTK-7000', model: 'CTK-7000', big: true, organ: { bars: 3, clicks: 1 }, buttons: [[0, 'Modulation button'], [1, 'Rotary button']] });
