// Yamaha PSR-S950, from the unit's own program in our emulator (docs/devices/yamaha-psr-s950.md).
import * as data from './yamaha-psr-s950-data.js';
import * as fxData from './yamaha-psr-s950-fx-data.js';
import { STYLES } from './yamaha-psr-s950-styles.js';
import { PADS } from './yamaha-psr-s950-pads.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-psr-s950', name: 'PSR-S950', gen: 709, data, mask: 1, fxData, fx: 'S950', insertions: 3, depths: [], panelParts: PANEL_PARTS, harmonyEcho: true, panelMore: { split: [36, 96], caps: true, pads: PADS }, styles: STYLES, eqHeld: true, noHarmony: [20], sameFx: ['yamaha-cvp-609', 'yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701'],
  stays: 'Registrations, songs and user voices stay on the unit: no message for them is known.',
  source: 'Made from the unit\'s own program (1.04), which we ran in our emulator',
});
