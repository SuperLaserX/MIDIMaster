// Roland E-15 Intelligent Synthesizer (1991): its GS sound module, from the owner's manual (docs/devices/roland-gs-arrangers.md).
import { gsArranger } from './roland-gs-arrangers.js';

export default gsArranger({ id: 'roland-e15', name: 'E-15', banks: [0], upper2: false });
