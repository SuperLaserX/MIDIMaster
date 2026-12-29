// Yamaha Clavinova CVP-207, from the Data List of the CVP-209 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-209-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-207', name: 'CVP-207', gen: 209, data, mask: 2, fx: '209A', insertions: 3, drawbars: 7, volume: 8, noFoot: "1 3/5'", same: ['yamaha-cvp-209', 'yamaha-cvp-207', 'yamaha-cvp-205'] });
