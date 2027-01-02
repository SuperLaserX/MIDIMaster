// Yamaha Clavinova CVP-709, from the MIDI Reference of the CVP-709 and the unit's own program in our emulator (docs/devices/yamaha-cvp-709.md).
import * as data from './yamaha-cvp-709-data.js';
import * as fxData from './yamaha-cvp-709-start-data.js';
import { STYLES } from './yamaha-cvp-709-styles.js';
import { arrangerDevice, PANEL_PARTS } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-cvp-709', name: 'CVP-709', gen: 709, kitStays: true, data, mask: 1, fxData, fx: '709', insertions: 6, eqHeld: true, panelParts: PANEL_PARTS, harmonyEcho: true, panelMore: { split: [21, 108], cvp: true }, styles: STYLES, sameFx: ['yamaha-cvp-709', 'yamaha-cvp-705', 'yamaha-cvp-701'],
  stays: 'Registrations, songs and user voices stay on the unit: no message for them is known.',
  source: 'Made from Yamaha\'s MIDI Reference and checked with the unit\'s own program (1.03) in our emulator',
});
