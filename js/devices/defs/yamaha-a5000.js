// Yamaha A5000 (1999), OS version 1.5: the A4000 with six effects, 126 voices and two MIDI inputs. The editor is made in yamaha-aseries.js. docs/devices/yamaha-a4000.md.
import { make } from './yamaha-aseries.js';
import { A5000 } from './yamaha-aseries-models.js';

export const { def, gapAfter, neverSend } = make(A5000);
export default def;
