// The Boss GT-001 editor against the unit's own OS 1.10 (helpers/gt100-emu.js).
import def, { P, _test as T } from '../js/devices/defs/boss-gt001.js';
import { takesEverything } from './helpers/gt100-emu.js';

takesEverything('GT-001', { P, T, def, image: 'gt001/GT-001.app' });
