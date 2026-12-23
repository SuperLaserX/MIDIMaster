// Oberheim Matrix-6R: the rack version of the Matrix-6, with the same OS, patches and messages (oberheim-matrix6.js). Its
// display leaves out the keyboard's master settings.
import { makeMatrix6 } from './oberheim-matrix6.js';

const made = makeMatrix6({ name: 'Matrix-6R', id: 'oberheim-matrix6r', rack: true });
export const _test = made;
export default made.def;
