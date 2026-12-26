// The Boss KATANA editor against the unit's own OS 4.00 (helpers/gt100-emu.js).
import def, { P, _test as T } from '../js/devices/defs/boss-katana.js';
import { takesEverything } from './helpers/gt100-emu.js';

takesEverything('KATANA', { P, T, def, image: 'katana/Katana.app' });
