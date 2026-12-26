// Roland RD-300NX (2011): stage piano. The small RD-700NX: live sets of three layers, a piano designer, one multi-effect.
// The editor is that of roland-rdgx.js with the tables of its own OS. docs/devices/roland-rd700gx.md
import { TONES, PATTERNS, KITS, SETS } from './roland-rdgx-fw.js';
import { rdStage } from './roland-rdgx.js';

export default rdStage({
  N: 'RD-300NX', id: 'rd3nx', model: [0x00, 0x00, 0x51], family: 'roland-rd300nx', designers: false, small: true,
  tones: TONES.rd3nx, patterns: PATTERNS.rdnx, kits: KITS, sets: SETS.rd3nx,
  setButtons: ['Clav / mallet', 'Strings / pad', 'Organ', 'Guitar / bass', 'Choir / scat', 'Brass / synth'],
  models: [],
  coverage: 'Edits the live set that plays: three layers, the piano designer, the multi-effect with all 139 types, chorus, reverb, rhythm and song levels. Selects and reads every live set; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
});
