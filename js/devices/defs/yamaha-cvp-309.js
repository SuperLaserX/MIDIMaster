// Yamaha Clavinova CVP-309 and CVP-307, from the Data List of the CVP-309 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-309-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-309', name: 'CVP-309 / CVP-307', gen: 309, data, mask: 1, fx: '309B', insertions: 5, same: ['yamaha-cvp-309', 'yamaha-cvp-305', 'yamaha-cvp-303', 'yamaha-cvp-301'] });
