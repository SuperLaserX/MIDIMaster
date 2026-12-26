// Yamaha A3000 (1997), OS version 2. The editor is made in yamaha-aseries.js. docs/devices/yamaha-a3000.md.
import { make } from './yamaha-aseries.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { def, gapAfter, neverSend } = make(A3000);
export default def;
