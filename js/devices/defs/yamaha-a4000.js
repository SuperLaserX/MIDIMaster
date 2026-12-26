// Yamaha A4000 (1999), OS version 1.5. The editor is made in yamaha-aseries.js. docs/devices/yamaha-a4000.md.
import { make } from './yamaha-aseries.js';
import { A4000 } from './yamaha-aseries-models.js';

export const { def, gapAfter, neverSend } = make(A4000);
export default def;
