// The Boss MS-3 editor against the unit's own OS 1.21 (helpers/gt100-emu.js).
import def, { P, _test as T } from '../js/devices/defs/boss-ms3.js';
import { takesEverything } from './helpers/gt100-emu.js';

takesEverything('MS-3', { P, T, def, image: 'ms3/MS-3.app' });
