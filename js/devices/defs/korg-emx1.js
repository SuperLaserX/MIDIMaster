// Korg ELECTRIBE MX (EMX-1, 2003): a groovebox with 256 patterns of 9 drum and 5 synth parts, and 64 songs. The editor is
// korg-esx-def.js, shared with the ESX-1; the bytes are in korg-esx-data.js.
import { unitData } from './korg-esx-data.js';
import { esxDef } from './korg-esx-def.js';

export default esxDef(unitData('emx1'), {
  minutes: 8, channel: 'Synth 1 channel (global)',
  coverage: 'Edits every setting, step, note and motion sequence of the 256 patterns, the 64 songs with their events, and the global settings. Checked with its own program in an emulator, not on hardware.',
  midi: [
    'The drum parts play from the notes of the Global page. The five synth parts have a channel each.',
    'Knobs send NRPN or the control changes of the Global page. The editor follows them.',
  ],
});
