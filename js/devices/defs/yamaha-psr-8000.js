// Yamaha PSR-8000, from its owner's manual (docs/devices/yamaha-psr-8000.md).
import * as data from './yamaha-psr-8000-data.js';
import * as fxData from './yamaha-psr-8000-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-psr-8000', name: 'PSR-8000', gen: 8000, data, mask: 1, fxData, fx: '8000', insertions: 4, coverage: 'Custom voices, samples and disks have no messages either. ',
  unitSetup: [
    { name: 'SYS/EX. RECEIVE', value: 'ON', where: 'F9: MIDI, SYSTEM, MESSAGE SWITCH', need: 'everything this editor does.', required: true },
    { name: 'SYS/EX. TRANSMIT', value: 'ON', where: 'F9: MIDI, SYSTEM, MESSAGE SWITCH', need: 'the editor to read the unit.', required: true },
    { name: 'Rx RECALL', value: 'XG Module', where: 'F9: MIDI, TEMPLATE', need: 'the 16 parts to play on their MIDI channels.', required: true },
    { name: 'CHORD SYS/EX. RECEIVE', value: 'ON', where: 'F9: MIDI, SYSTEM, MESSAGE SWITCH', when: 'for the page Panel', need: 'the chords of the page Panel.' },
    { name: 'HOST SELECT switch', value: 'MIDI', when: 'with MIDI cables', need: 'the MIDI connectors to work.', required: true },
  ],
});
