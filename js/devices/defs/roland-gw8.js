// Roland GW-8 workstation (2008): the General MIDI 2 messages it takes (roland-gm2-piano.js), with its 1152 tones and 41 drum sets.
// From its MIDI Implementation and owner's manual only; its program was not opened. Notes: docs/devices/roland-gw8.md.
import { gm2Piano } from './roland-gm2-piano.js';
import * as D from './roland-gw8-data.js';

export default gm2Piano({
  id: 'roland-gw8', name: 'GW-8', noun: 'GW-8', ident: [0x36, 2, 0, 0, 0, 7, 0, 0], legato: true,
  tones: D.TONES, kits: D.KITS, gm2Groups: D.GM2,
  coverage: 'Sets the sound, mix, tuning and effects of the 16 parts, by the names of the panel. The GW-8 does not send its settings. Its performances, user tones, MFX, styles and songs have no MIDI messages. Built from Roland\'s documents, not checked on hardware.',
  unitSetup: [
    { name: 'BACKING TYPE', value: 'SONG', where: 'The [SONG] button', need: 'all 16 channels.', more: 'In STYLE mode, the channels play the parts of the style: 10 drums, 2 bass, 4 upper, 11 lower.', required: true },
    { name: 'MIDI Rx Switch', value: 'ON', where: '[MENU], System, MIDI', need: 'everything this editor sends.', required: true },
    { name: 'Rx Program Change', value: 'ON', where: '[MENU], System, MIDI', need: 'the tones.', required: true },
  ],
  midiNotes: ['MIDI clock with Rx Sync ON, Start, Continue and Stop: the song or style player follows.', 'The multi effect (MFX) is only for the part that you play on the GW-8 itself.'],
});
