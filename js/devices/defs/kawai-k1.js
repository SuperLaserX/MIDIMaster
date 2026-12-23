// Kawai K1 (1988), K1m (table-top module) and K1r (rack): one sound memory (kawai-k1-common.js; docs/devices/kawai-k1.md).
import { kawaiK1 } from './kawai-k1-common.js';

export default kawaiK1({ id: 'kawai-k1', model: 'K1', outputs: ['R', 'L+R', 'L'] });
