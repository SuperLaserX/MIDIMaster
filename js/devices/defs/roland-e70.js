// Roland E-70 Intelligent Synthesizer (1991): its GS sound module, from the owner's manual (docs/devices/roland-gs-arrangers.md).
import { gsArranger } from './roland-gs-arrangers.js';

export default gsArranger({ id: 'roland-e70', name: 'E-70', banks: [0, 127], panel: false });
