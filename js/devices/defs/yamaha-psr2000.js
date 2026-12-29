// Yamaha PSR-2000, from the MIDI tables in the Data List of the CVP-209 (docs/devices/yamaha-cvp-209.md).
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-psr2000', name: 'PSR-2000', gen: 'psr', mask: 0, fx: 'psrA', insertions: 3, partEq: false, drawbars: 7, volume: 8, noFoot: "1 3/5'", sameFx: ['yamaha-psr-2100'], coverage: 'Its panel voices show as numbers: their list is in another document. ' });
