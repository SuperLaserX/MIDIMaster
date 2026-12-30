// Yamaha Clavinova CVP-701, from the MIDI Reference of the CVP-709 (docs/devices/yamaha-cvp-709.md).
import * as fxData from './yamaha-cvp-709-start-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-701', name: 'CVP-701', gen: 709, kitStays: true, data: null, fxData, fx: '701', insertions: 3, mic: false, harmony: false, sameFx: ['yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701'], coverage: 'Its panel voices show as numbers: their list is in another document. ' });
