// Korg 01/W Pro and Pro X: the 01/W with a longer keyboard, one more multisound and ten more drum sounds; docs/devices/korg-01wpro.md.

import { w01Def } from './korg-01w-objects.js';
import { SETUP, COVERAGE } from './korg-01w.js';

export default w01Def({ name: '01/W Pro', members: [3, 4], pro: true, unitSetup: SETUP, coverage: COVERAGE });
