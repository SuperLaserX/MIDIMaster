// Yamaha PSR-1100, from the Data List of the PSR-2100 (docs/devices/yamaha-cvp-209.md).
import * as data from './yamaha-psr-2100-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-psr-1100', name: 'PSR-1100', gen: 'psr', data, mask: 2, fx: 'psrC', eq: false, mic: false, harmony: false, same: ['yamaha-psr-2100', 'yamaha-psr-1100'], sameFx: ['yamaha-psr-1000'] });
