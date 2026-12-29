// Polyend Play+ (2023): the Play with three synthesizers and more memory. The files are the Play's (polyend-play.js), with patches of its own
// (polyend-play-patches.js). From its own program, 1.3.0. docs/devices/polyend-play.md.
import { playDefinition } from './polyend-play.js';
import { plusPatches } from './polyend-play-patches.js';

export default playDefinition({ plus: true, unit: 'Play+', more: plusPatches });
