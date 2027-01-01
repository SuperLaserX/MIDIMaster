// Roland KR-75 digital piano (1998): the sound source of the E-500. roland-e500.js, docs/devices/roland-e500.md.
import { COMPUTER, e500Family } from './roland-e500.js';

const { def, _test } = e500Family({ id: 'roland-kr75', name: 'KR-75', setup: [COMPUTER] });
export { _test };
export default def;
