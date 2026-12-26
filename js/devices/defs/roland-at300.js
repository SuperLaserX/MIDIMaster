// Roland Atelier AT-300 / AT-100 / AT-75 (OS 1.20, one program for the three): roland-atelier.js with roland-at300-data.js.
import { atelier } from './roland-atelier.js';
import * as data from './roland-at300-data.js';

const { def, _test } = atelier({
  id: 'roland-at300', name: 'AT-300', data, model: 0x18,
  coverage: 'Edits the sound source behind MIDI IN of the AT-300, AT-100 and AT-75: 16 GS parts, both drum maps, reverb, chorus, insertion effect. The organ cannot send these settings. Not covered: keyboard voices, registrations, rhythms. Checked with its own OS 1.20 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI IN Mode', value: 'MODE 1', where: 'Press [Utility], select MIDI, then MIDI IN Mode', need: 'every MIDI channel to play its GS part.', required: true, more: 'With MODE 2 the organ uses some channels for its keyboards and the rhythm.' },
  ],
  midiNotes: ['The GS parts receive on all 16 channels. What you play on the keyboards goes out on the channels of TxMIDI Channel.', 'Program changes with CC 0 and CC 32 select 1546 tones.'],
});
export { _test };
export default def;
