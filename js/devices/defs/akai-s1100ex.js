// Akai S1100EX: the S1100 as an expander for a second set of voices. Its own OS 1.36 takes every message as the S1100 does.
import { makeDef } from './akai-s1000-common.js';
import { screenPage } from './akai-s1100-screen.js';
export default makeDef({ id: 'akai-s1100ex', model: 'S1100EX', kind: true, pages: screenPage });
