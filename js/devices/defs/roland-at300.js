// Roland Atelier AT-300 / AT-100 / AT-75 (OS 1.20, one program for the three): roland-atelier.js with roland-at300-data.js.
import { atelier } from './roland-atelier.js';
import * as data from './roland-at300-data.js';

const { def, _test } = atelier({
  id: 'roland-at300', name: 'AT-300', data, model: 0x18, small: true,
  coverage: 'Edits the sound source behind MIDI IN of the AT-300, AT-100 and AT-75: 16 GS parts, both drum maps, reverb, chorus, insertion effect. And the voices and settings of the keyboards (page Keyboards), built from the MIDI Implementation. The organ cannot send any of it. Not covered: registrations, rhythms. GS pages checked with its own OS 1.20 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI IN Mode', value: 'MODE 1 or MODE 2', where: 'Press [Utility], select MIDI, then MIDI IN Mode', need: 'the GS pages (MODE 1) or the page Keyboards (MODE 2).', required: true, more: 'MODE 1: all channels play GS parts. MODE 2: 1 to 4 play Solo, Pedal, Lower, Upper; 11 drums, 16 control; the others GS.' },
  ],
  midiNotes: ['The GS parts receive on all 16 channels. What you play on the keyboards goes out on the channels of TxMIDI Channel.', 'Program changes with CC 0 and CC 32 select 1546 tones.'],
});
export { _test };
export default def;
