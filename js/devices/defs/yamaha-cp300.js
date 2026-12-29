// Yamaha CP300 stage piano, from its owner's manual (docs/devices/yamaha-cp300.md).
import * as data from './yamaha-cp300-data.js';
import * as fxData from './yamaha-cp300-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

/** Its own bulk dumps (manual page 136): F0 43 0n 7F yy 04 ...; the manual does not print the byte yy, so the editor keeps such a dump as it came. */
const isDump = (raw) => raw?.length > 12 && raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0 && raw[3] === 0x7f && raw[5] === 4;

export default arrangerDevice({
  id: 'yamaha-cp300', name: 'CP300', gen: 'cp300', data, mask: 1, fxData, fx: 'cp300', insertions: 3, starts: { reverb: [1, 0], chorus: [65, 0], variation: [5, 0] },
  isDump, dumpLabel: 'Performances and voice settings (bulk dump)',
  coverage: 'A dump that you start on the unit (BulkDump: current settings, performances, voice settings) can be kept and sent back as it is. ',
  stays: 'Songs and the contents of performances cannot be edited: the manual does not describe their data.',
  unitSetup: [
    { name: 'ReceiveParameter: SysEx', value: 'On', where: '[MIDI SETTING] button', need: 'everything this editor does.', required: true },
    { name: 'TransmitParameter: SysEx', value: 'On', where: '[MIDI SETTING] button', need: 'the editor to read the unit.', required: true },
    { name: 'MidiInChannel: Ch 1-16', value: 'Song', where: '[MIDI SETTING] button', need: 'the 16 parts to play on their MIDI channels.', required: true },
  ],
});
