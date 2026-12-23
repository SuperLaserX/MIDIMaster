// Novation KS4, OS 2.1: see novation-ks-common.js and docs/devices/novation-ks.md.

import { ksDefinition, KS_SETUP } from './novation-ks-common.js';

export default ksDefinition({ id: 'novation-ks4', name: 'KS4', octaves: [-3, 4], unitSetup: KS_SETUP });
