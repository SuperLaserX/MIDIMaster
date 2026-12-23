// Oberheim Matrix-12: two Xpanders with a keyboard. The same singles; its multi has 12 voices and 6 zones
// (oberheim-xpander.js, docs/devices/oberheim-xpander.md).
import { makeXpander } from './oberheim-xpander.js';

const made = makeXpander({ name: 'Matrix-12', id: 'oberheim-matrix12', m12: true });
export const _test = made;
export default made.def;
