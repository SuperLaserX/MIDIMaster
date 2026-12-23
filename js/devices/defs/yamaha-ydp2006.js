// Yamaha YDP2006: see yamaha-ydg.js, the editor of both units that share its OS.
import { build } from './yamaha-ydg.js';

const { def, _test } = build('ydp2006');
export default def;
export { _test };
