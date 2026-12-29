// Yamaha Clavinova CVP-301, from the Data List of the CVP-309 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-309-data.js';
import { arrangerDevice, DEPTHS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-301', name: 'CVP-301', gen: 309, data, mask: 8, fx: '309S', insertions: 3, depths: DEPTHS.soft, mic: false, harmony: false, same: ['yamaha-cvp-309', 'yamaha-cvp-305', 'yamaha-cvp-303', 'yamaha-cvp-301'], sameFx: ['yamaha-cvp-305', 'yamaha-cvp-303', 'yamaha-cvp-301'] });
