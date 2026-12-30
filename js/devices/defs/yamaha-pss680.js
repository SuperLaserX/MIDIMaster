// Yamaha PSS-680: the PSS-480's sound engine, memories and messages on a larger keyboard. Its own program was run too; everything is in
// yamaha-pss480.js; docs/devices/yamaha-pss480.md.
import { buildPss } from './yamaha-pss480.js';

export default buildPss({ id: 'yamaha-pss680', name: 'PSS-680', unit: 'PSS-680' });
