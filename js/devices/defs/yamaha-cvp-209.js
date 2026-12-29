// Yamaha Clavinova CVP-209, from its Data List (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-cvp-209-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-209', name: 'CVP-209', gen: 209, data, mask: 1, fx: '209A', insertions: 5, fullInsertions: [0, 1, 2, 3], drawbars: 8, volume: 9, same: ['yamaha-cvp-209', 'yamaha-cvp-207', 'yamaha-cvp-205'] });
