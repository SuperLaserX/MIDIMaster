// Roland Aerophone AE-20 (2021): the AE-30 without motion sensor, thumb pad and intelligent harmony. Everything is in roland-ae30-core.js. docs/devices/roland-ae30.md.
import { aerophone } from './roland-ae30-core.js';

const { def, _test } = aerophone({ id: 'roland-ae20', name: 'AE-20', number: 1, motion: false });
export { def, _test };
export default def;
