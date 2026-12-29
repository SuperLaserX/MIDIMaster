// Roland Aerophone Pro AE-30 (2021). Everything is in roland-ae30-core.js. docs/devices/roland-ae30.md.
import { aerophone } from './roland-ae30-core.js';

const { def, _test } = aerophone({ id: 'roland-ae30', name: 'AE-30', number: 0, motion: true });
export { def, _test };
export default def;
