// Roland Atelier AT-900 / AT-800 / AT-900C (OS 1.22, one program for the three): roland-atelier.js with roland-at900-data.js. Its main
// computer hands every message of MIDI IN to a sound board that plays the same GS sound source as the AT-300, with other tones in the banks
// from 80.
import { atelier } from './roland-atelier.js';
import * as data from './roland-at900-data.js';

const { def, _test } = atelier({
  id: 'roland-at900', name: 'AT-900', data, model: 0x17,
  coverage: 'Edits the sound source behind MIDI IN of the AT-900, AT-900C and AT-800: 16 GS parts, both drum maps, reverb, chorus, insertion effect. The organ cannot send these settings. Not covered: keyboard voices, registrations, rhythms. Checked with its own OS 1.22 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI IN Mode', value: 'MODE 1', where: 'Touch <System> on the main screen, then MIDI IN Mode', need: 'every MIDI channel to play its GS part.', required: true, more: 'With MODE 2 the organ uses some channels for its keyboards and the rhythm.' },
  ],
  midiNotes: ['The GS parts receive on all 16 channels. What you play on the keyboards goes out on the channels of Tx MIDI Ch..', 'Program changes with CC 0 and CC 32 select 1394 tones.'],
});
export { _test };
export default def;
