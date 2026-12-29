// Yamaha PSR-1000, from the MIDI tables in the Data List of the CVP-209 (docs/devices/yamaha-cvp-209.md).
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-psr-1000', name: 'PSR-1000', gen: 'psr', mask: 0, fx: 'psrC', eq: false, mic: false, harmony: false, sameFx: ['yamaha-psr-1100'], coverage: 'Its panel voices show as numbers: their list is in another document. ' });
