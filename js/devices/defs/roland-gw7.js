// Roland GW-7 workstation (2005): the channel messages of its MIDI chart (roland-gm2-piano.js without system exclusive), with its 606 tones and 51 drum sets.
// From its owner's manual only; its program was not opened. Notes: docs/devices/roland-gw7.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-gw7-data.js';

export default gm2Piano({
  id: 'roland-gw7', name: 'GW-7', noun: 'GW-7', identify: false, universal: false, drumOn: 9, start: [[0, 2, 0], [0, 2, 0]],
  tones: D.TONES, kits: D.KITS,
  coverage: 'Sets the tone, mix, sound, portamento and tuning of the 16 channels, by the names of the panel. The GW-7 does not send these settings. Its user tones, performances, effect types, styles and songs are not covered: their messages are not in its manual. Built from Roland\'s manual, not checked on hardware.',
  noDump: 'The GW-7 sends only its user tones and performances, from its own Bulk Dump page. Their layout is not in its manual, so there is no complete dump.',
  unitSetup: [
    { name: 'MODE', value: 'SONG', where: 'The [SONG] button', need: 'all 16 channels.', more: 'In Style mode, the channels play the parts of the style: 10 drums, 2 bass, 4 main, 6 dual, 11 split.', required: true },
    { name: 'MIDI TxRx', value: 'ALL', where: '[FUNCTION], Edit System', need: 'everything this editor sends.', required: true },
    { name: 'Prog TxRx', value: 'ON', where: '[FUNCTION], Edit System', need: 'the tones.', required: true },
  ],
  midiNotes: ['Notes on all 16 channels, pitch bend, CC 1 modulation, CC 64 hold, CC 66 sostenuto, CC 67 soft, CC 84 portamento control, pressure of keys and channels.', 'MIDI clock with Sync Rx ON, Start, Stop and Song Position: the song or style player follows.', 'The multi effect (MFX) is only set on the GW-7 itself.'],
});
