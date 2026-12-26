// The Boss GT-100 editor against the unit's own OS 2.12 (helpers/gt100-emu.js).
import def, { P, _test as T } from '../js/devices/defs/boss-gt100.js';
import { takesEverything } from './helpers/gt100-emu.js';

takesEverything('GT-100', { P, T, def, image: 'gt100/GT-100.app' });
