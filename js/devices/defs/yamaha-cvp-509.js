// Yamaha Clavinova CVP-509, from the Data List of the CVP-509 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-509-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-509', name: 'CVP-509', gen: 309, data, mask: 1, fx: '509B', insertions: 6, same: ['yamaha-cvp-509', 'yamaha-cvp-505', 'yamaha-cvp-503', 'yamaha-cvp-501'] });
