// Roland RD-700NX (2010): stage piano. Live sets of four layers with a tone each, piano, electric piano and tone wheel designers, eight
// multi-effects. The editor is that of roland-rdgx.js with the tables of its own OS. docs/devices/roland-rd700gx.md
import { TONES, PATTERNS, KITS, SETS } from './roland-rdgx-fw.js';
import { rdStage } from './roland-rdgx.js';

export default rdStage({
  N: 'RD-700NX', id: 'rdnx', model: [0x00, 0x00, 0x50], family: 'roland-rd700nx', designers: true, resonance: true,
  tones: TONES.rdnx, patterns: PATTERNS.rdnx, kits: KITS, sets: SETS.rdnx,
  setButtons: ['Clav', 'Mallet', 'Strings', 'Pad', 'Organ', 'Guitar', 'Bass', 'Choir / scat', 'Brass', 'Synth'],
  models: ['Tine EP', 'Tine EP 2', 'FM Tine', 'Tine EP 3', 'Tine EP 4', 'Reed EP', 'Reed Bell', 'Reed EP 2', 'Reed EP 3', 'Reed EP 4', 'SA EP 1', 'SA EP 2'],
  fxNote: 'The first multi-effect of a layer goes into the second one.',
  coverage: 'Edits the live set that plays: four layers, the piano, electric piano and tone wheel designers, eight multi-effects with all 139 types, the resonance, rhythm and song levels. Selects and reads every live set; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
});
