// Roland RD-700GX (2008): stage piano. Setups with four keyboard zones that play 16 parts, piano, electric piano and tone wheel designers,
// eight multi-effects. The editor is that of roland-rdgx.js with the tables of its own OS. docs/devices/roland-rd700gx.md
import { TONES, PATTERNS, STYLES } from './roland-rdgx-fw.js';
import { rdStage } from './roland-rdgx.js';

export default rdStage({
  N: 'RD-700GX', id: 'rdgx', model: [0x00, 0x00, 0x2b], family: 'roland-rd700gx', gx: true, designers: true,
  tones: TONES.rdgx, patterns: PATTERNS.rdgx, styles: STYLES,
  buttons: ['Piano', 'E.Piano', 'Clav / mallet', 'Organ', 'Strings', 'Pad', 'Guitar / bass', 'Brass / winds', 'Voice / synth', 'Rhythm / GM2'],
  models: ['Tine EP', 'Reed EP', 'SA EP 1', 'SA EP 2', 'Reed Bell', 'Tine EP 2', 'FM Tine', 'Reed EP 2'],
  fxNote: 'The first multi-effect of a zone goes into the second one.',
  unitSetup: [{ name: 'Device ID', value: '17', where: '[EDIT], 0. System', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true, more: 'The unit goes back to 17 each time it is switched on.' }],
  coverage: 'Edits the setup that plays: zones, 16 parts, the piano, electric piano and tone wheel designers, eight multi-effects with all 138 types, rhythm and arpeggio. Reads all 100 setups; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
});
