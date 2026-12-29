// Yamaha PSR-2100, from its Data List (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-psr-2100-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-psr-2100', name: 'PSR-2100', gen: 'psr', data, mask: 1, fx: 'psrA', insertions: 3, partEq: false, drawbars: 7, volume: 8, noFoot: "1 3/5'", same: ['yamaha-psr-2100', 'yamaha-psr-1100'], sameFx: ['yamaha-psr2000'] });
