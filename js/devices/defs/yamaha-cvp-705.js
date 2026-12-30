// Yamaha Clavinova CVP-705, from the MIDI Reference of the CVP-709 (docs/devices/yamaha-cvp-709.md).
import * as fxData from './yamaha-cvp-709-start-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({ id: 'yamaha-cvp-705', name: 'CVP-705', gen: 709, kitStays: true, data: null, fxData, fx: '709', insertions: 3, sameFx: ['yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701'], coverage: 'Its panel voices show as numbers: their list is in another document. The names of the harmony and vocal effect settings come from the CVP-709; the MIDI Reference has one list for both. ' });
