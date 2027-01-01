// Roland E-300 Intelligent Keyboard (1998): the sound source of the E-500. roland-e500.js, docs/devices/roland-e500.md.
import { COMPUTER, e500Family } from './roland-e500.js';

const { def, _test } = e500Family({ id: 'roland-e300', name: 'E-300', setup: [COMPUTER] });
export { _test };
export default def;
