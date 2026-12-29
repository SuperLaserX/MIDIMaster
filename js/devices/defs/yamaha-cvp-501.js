// Yamaha Clavinova CVP-501, from the Data List of the CVP-509 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-509-data.js';
import { arrangerDevice, DEPTHS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-501', name: 'CVP-501', gen: 309, data, mask: 8, fx: '509S', insertions: 3, depths: DEPTHS.soft, mic: false, harmony: false, same: ['yamaha-cvp-509', 'yamaha-cvp-505', 'yamaha-cvp-503', 'yamaha-cvp-501'], sameFx: ['yamaha-cvp-505', 'yamaha-cvp-503', 'yamaha-cvp-501'] });
