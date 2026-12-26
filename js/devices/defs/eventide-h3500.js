// Eventide H3500 DFX with OS 2.17: eventide-h3000-def.js.
import { buildDef } from './eventide-h3000-def.js';
import { withTiliqua } from './eventide-h3500-tiliqua.js';

export default withTiliqua(buildDef('h3500'));
