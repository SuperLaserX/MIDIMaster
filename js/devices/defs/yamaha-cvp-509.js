// Yamaha Clavinova CVP-509, from the Data List of the CVP-509 and the unit's own program (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-509-data.js';
import * as fxData from './yamaha-cvp-509-fx-data.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-cvp-509', name: 'CVP-509', gen: 309, data, mask: 1, fxData, fx: '509B', insertions: 6, eqHeld: true, panelParts: PANEL_PARTS, same: ['yamaha-cvp-509', 'yamaha-cvp-505', 'yamaha-cvp-503', 'yamaha-cvp-501'],
  source: 'Made from Yamaha\'s Data List and checked with the unit\'s own program (1.30) in our emulator',
});
