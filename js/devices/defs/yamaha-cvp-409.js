// Yamaha Clavinova CVP-409 and CVP-407, from the Data List of the CVP-409 and the unit's own program (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-409-data.js';
import * as fxData from './yamaha-cvp-409-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-cvp-409', name: 'CVP-409 / CVP-407', gen: 309, data, mask: 1, fxData, fx: '409B', insertions: 5, eqHeld: true, panelParts: [[0, 'Right 1', true], [1, 'Right 2'], [3, 'Left']], same: ['yamaha-cvp-409', 'yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'],
  source: 'Made from Yamaha\'s Data List and checked with the unit\'s own program (1.30) in our emulator',
});
