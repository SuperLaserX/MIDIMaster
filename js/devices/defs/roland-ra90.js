// Roland RA-90 Realtime Arranger (1991): its GS sound module, from the owner's manual (docs/devices/roland-gs-arrangers.md).
import { gsArranger } from './roland-gs-arrangers.js';

export default gsArranger({ id: 'roland-ra90', name: 'RA-90', banks: [0, 127] });
