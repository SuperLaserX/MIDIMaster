// Korg 01R/W, the rack; docs/devices/korg-01rw.md.

import { w01Def } from './korg-01w-objects.js';
import { SETUP, COVERAGE } from './korg-01w.js';

export default w01Def({ name: '01R/W', members: [2], unitSetup: SETUP, coverage: COVERAGE });
