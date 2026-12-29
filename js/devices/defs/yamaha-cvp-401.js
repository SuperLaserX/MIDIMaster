// Yamaha Clavinova CVP-401, from the Data List of the CVP-409 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-409-data.js';
import { arrangerDevice, DEPTHS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-401', name: 'CVP-401', gen: 309, data, mask: 8, fx: '409S', insertions: 3, depths: DEPTHS.soft, mic: false, harmony: false, same: ['yamaha-cvp-409', 'yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'], sameFx: ['yamaha-cvp-405', 'yamaha-cvp-403', 'yamaha-cvp-401'] });
