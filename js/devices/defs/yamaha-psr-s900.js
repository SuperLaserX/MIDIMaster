// Yamaha PSR-S900, from its own program (docs/devices/yamaha-psr-s900.md).
import * as data from './yamaha-psr-s900-data.js';
import * as fxData from './yamaha-psr-s900-fx-data.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-psr-s900', name: 'PSR-S900', gen: 309, data, mask: 1, fxData, fx: 'S900', insertions: 3, led: null, depths: [], openBanks: true, eqHeld: true, panelParts: PANEL_PARTS,
  coverage: 'The list has the Live!, Cool! and Sweet! voices; the other panel voices go by their bank numbers. ',
  source: 'Made from the unit\'s own program (1.30), which we ran in our emulator',
});
