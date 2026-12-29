// Yamaha P-250 stage piano, from its Data List (docs/devices/yamaha-p-250.md): the sound engine of the CP300 with a longer list of effect types.
import { DRUM_NOTES, KITS, PANEL } from './yamaha-cp300-data.js';
import * as fxData from './yamaha-p-250-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

export default arrangerDevice({
  id: 'yamaha-p-250', name: 'P-250', gen: 'cp300', data: { DRUM_NOTES, KITS, PANEL: { 'Drum kits': PANEL['Drum kits'] } }, mask: 1, openBanks: true, fxData, fx: 'p250', insertions: 3, starts: { reverb: [1, 0], chorus: [65, 0], variation: [5, 0] },
  coverage: 'The voices of the panel are chosen by bank and program number: its Data List does not name their banks. ',
  stays: 'Songs, performances and stored voices cannot be edited: Yamaha publishes no messages for them.',
  unitSetup: [
    { name: 'HOST SELECT', value: 'MIDI (USB for a USB cable)', where: 'HOST SELECT switch', need: 'the connection that you use.', required: true },
    { name: 'ReceiveParameter', value: 'All data: On', where: '[MIDI SETTING] button', need: 'everything this editor does.', required: true },
    { name: 'TransmitParameter', value: 'All data: On', where: '[MIDI SETTING] button', need: 'the editor to read the unit.', required: true },
    { name: 'MidiInChannel: Ch 1-16', value: 'Song', where: '[MIDI SETTING] button', need: 'the 16 parts to play on their MIDI channels.', required: true },
  ],
});
