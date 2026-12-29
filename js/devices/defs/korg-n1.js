// Korg N1. The N1 (88 keys): 563 multisounds, four outputs. docs/devices/korg-n5.md.

import { definition, setup } from './korg-n5-common.js';

export default definition({ name: 'N1', member: 0x0f, sounds: true, drums: false, four: true, keys: [21, 108], rack: false, setup: setup() });
