// The Roland SD-90 editor against the unit's own OS 1.03, run in tools/roland/sd90 (skipped without its image).
import { osTests } from './helpers/roland-sd-os.js';
import def, { _test as T } from '../js/devices/defs/roland-sd90.js';

osTests({ def, T, unit: 'sd90', name: 'SD-90' });
