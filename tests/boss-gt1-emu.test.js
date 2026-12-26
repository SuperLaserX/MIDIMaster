// The Boss GT-1 editor against the unit's own OS 1.09 (helpers/gt100-emu.js).
import def, { P, _test as T } from '../js/devices/defs/boss-gt1.js';
import { takesEverything } from './helpers/gt100-emu.js';

takesEverything('GT-1', { P, T, def, image: 'gt1/GT-1.app' });
