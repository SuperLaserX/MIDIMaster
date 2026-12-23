// Yamaha YDG2030: see yamaha-ydg.js, the editor of both units that share its OS.
import { build } from './yamaha-ydg.js';

const { def, _test } = build('ydg2030');
export default def;
export { _test };
