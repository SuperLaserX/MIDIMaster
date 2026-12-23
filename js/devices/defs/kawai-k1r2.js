// Kawai K1rII (1989): the K1r with four outputs and a drum section of its own (kawai-k1-common.js; docs/devices/kawai-k1.md).
import { kawaiK1 } from './kawai-k1-common.js';

export default kawaiK1({ id: 'kawai-k1r2', model: 'K1rII', outputs: ['1', '2', '3', '4'], drums: true });
