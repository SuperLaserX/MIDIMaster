// Roland EM-2000 Creative Keyboard (1998): the sound module and the styles of the G-1000 (roland-g1000.js); tone maps, drum sets and style
// list compared in its manual (docs/devices/roland-gs-arrangers.md).
import { g1000Module } from './roland-g1000.js';
import { withStyles } from './roland-gs-arrangers.js';
import { G1000_STYLES } from './roland-gs-styles.js';

export const SC = g1000Module({ id: 'roland-em2000', name: 'EM-2000' });
SC.def.fromDocs = true;
SC.def.coverage = SC.def.coverage.replace('performance memories', 'user programs');
SC.def.unitSetup = [
  { name: 'MIDI port', value: 'A', where: 'MIDI Port page, button [MIDI PORT]', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on circuit B parts A and B change places.' },
  SC.def.unitSetup[1],
];
export default withStyles(SC.def, { name: 'EM-2000', styles: G1000_STYLES });
