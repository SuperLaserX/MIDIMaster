// Casio CTK-7200, CTK-7300 and WK-7600 (casio-ctk.js; docs/devices/casio-ctk-6000.md).
import { makeCtk } from './casio-ctk.js';
export default makeCtk({ unit: 'CTK-7200', model: 'CTK-7200', big: true, organ: { bars: 8, clicks: 2 }, buttons: [[0, 'Modulation button'], [1, 'Rotary button']], eq: true, reverb0: true });
