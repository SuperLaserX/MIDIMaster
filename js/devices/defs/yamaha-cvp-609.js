// Yamaha Clavinova CVP-609, from the unit's own program in our emulator (docs/devices/yamaha-cvp-709.md).
import * as data from './yamaha-cvp-609-data.js';
import * as fxData from './yamaha-cvp-609-fx-data.js';
import { VOCAL_MORE_609 } from './yamaha-cvp-vocal-data.js';
import { STYLES } from './yamaha-cvp-609-styles.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-cvp-609', name: 'CVP-609', gen: 709, data, mask: 1, fxData, fx: '609', insertions: 6, panelParts: PANEL_PARTS, harmonyEcho: true, panelMore: { split: [21, 108], caps: true, cvp: true }, styles: STYLES, eqHeld: true, noHarmony: [20], vocalMore: VOCAL_MORE_609, sameFx: ['yamaha-cvp-609', 'yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701'],
  stays: 'Registrations, songs and user voices stay on the unit: no message for them is known.',
  source: 'Made from Yamaha\'s Data List and checked with the unit\'s own program (1.23) in our emulator',
});
