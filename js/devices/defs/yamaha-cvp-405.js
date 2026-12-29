// Yamaha Clavinova CVP-405, from the Data List of the CVP-409 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-409-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-405', name: 'CVP-405', gen: 309, data, mask: 2, fx: '409S', insertions: 3, same: ['yamaha-cvp-409', 'yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'], sameFx: ['yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'] });
