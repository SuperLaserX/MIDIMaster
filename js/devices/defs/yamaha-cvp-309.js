// Yamaha Clavinova CVP-309 and CVP-307, from the Data List of the CVP-309 and the unit's own program (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-309-data.js';
import * as fxData from './yamaha-cvp-309-fx-data.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-cvp-309', name: 'CVP-309 / CVP-307', gen: 309, data, mask: 1, fxData, fx: '309B', insertions: 5, eqHeld: true, panelParts: PANEL_PARTS, same: ['yamaha-cvp-309', 'yamaha-cvp-305', 'yamaha-cvp-303', 'yamaha-cvp-301'],
  source: 'Made from Yamaha\'s Data List and checked with the unit\'s own program (1.80) in our emulator',
});
