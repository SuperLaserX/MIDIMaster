// Casio AT-3 and AT-5 (casio-ctk.js; docs/devices/casio-ctk-6000.md).
import { makeCtk } from './casio-ctk.js';
export default makeCtk({ unit: 'AT-3', model: 'AT-3', big: true, buttons: [[0, 'Modulation button']], scale: true });
