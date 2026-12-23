// Novation KS5, OS 2.1: see novation-ks-common.js and docs/devices/novation-ks.md.

import { ksDefinition, KS_SETUP } from './novation-ks-common.js';

export default ksDefinition({ id: 'novation-ks5', name: 'KS5', octaves: [-3, 3], unitSetup: KS_SETUP });
