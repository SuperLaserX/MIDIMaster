// Yamaha Clavinova CVP-205 and CVP-203, from the Data List of the CVP-209 (docs/devices/yamaha-cvp-209.md). The CVP-203 has no microphone.
import * as data from './yamaha-cvp-209-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-205', name: 'CVP-205 / CVP-203', gen: 209, data, mask: 4, fx: '209C', eq: false, partEq: false, harmony: false, same: ['yamaha-cvp-209', 'yamaha-cvp-207', 'yamaha-cvp-205'], coverage: 'The microphone is on the CVP-205 only. ' });
