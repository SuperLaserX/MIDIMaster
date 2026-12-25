// Korg ELECTRIBE SX (ESX-1, 2003): a sampling groovebox with 256 patterns of 15 parts, 64 songs and 384 samples. The editor is
// korg-esx-def.js, shared with the EMX-1; the bytes are in korg-esx-data.js, the card file with the samples in korg-esx-card.js.
import { unitData } from './korg-esx-data.js';
import { esxDef } from './korg-esx-def.js';

export default esxDef(unitData('esx1'), {
  minutes: 7, channel: 'Keyboard 1 channel (global)',
  coverage: 'Edits every setting, step, note and motion sequence of the 256 patterns, the 64 songs with their events, and the global settings. Opens, changes and saves card files (.ESX) with their samples. Checked with its own program in an emulator, not on hardware.',
  midi: [
    'The drum, stretch, slice and Audio In parts play from the notes of the Global page. Keyboard 1 and 2 have a channel each.',
    'Knobs send NRPN or the control changes of the Global page. The editor follows them.',
    'Samples do not travel over MIDI. Save all data on the card (Global mode) and open the file on the Samples page.',
  ],
});
