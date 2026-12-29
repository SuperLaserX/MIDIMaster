// Yamaha Clavinova CVP-409 and CVP-407, from the Data List of the CVP-409 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-409-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-409', name: 'CVP-409 / CVP-407', gen: 309, data, mask: 1, fx: '409B', insertions: 5, same: ['yamaha-cvp-409', 'yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'] });
