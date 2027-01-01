// Roland EM-50 Creative Keyboard (1998), from its MIDI Implementation and manual: roland-em20.js, docs/devices/roland-em20.md.
import { creativeKeyboard } from './roland-em20.js';
import { EM50_STYLES } from './roland-em20-data.js';

const MENU = 'MENU: MIDI, then [ENTER]';
export const creative50 = ({ id, name, others }) => creativeKeyboard({
  id, name, others, styles: EM50_STYLES, notCovered: 'user programs, Custom Styles and songs: the unit sends them with its own function Dump Tx',
  unitSetup: [
    { name: 'NRPN', value: 'On', where: MENU, need: 'the part switches of the Arranger page.', more: 'It is off from the factory. [ENTER] confirms the parameter, MENU up / down changes it.' },
    { name: 'Basic Ch', value: '13', where: MENU, need: 'the part switches of the Arranger page.', more: 'Another channel works too: choose it on the Arranger page.' },
    { name: 'Style Ch', value: '10', where: MENU, need: 'the choice of styles here.' },
    { name: 'Sync Rx', value: 'Aut A', where: MENU, need: 'Start and Stop.' },
  ],
});
export default creative50({ id: 'roland-em50', name: 'EM-50', others: ['roland-em20', 'roland-em30'] });
