// Novation Summit, operating system V2 (build 232): two Peaks in one, a patch in Single mode or a multi of two patches. The whole editor is
// in novation-peak-common.js, shared with the Peak. Notes for every byte and message: docs/devices/novation-summit.md.

import { makeDef } from './novation-peak-common.js';

export const { def, internals } = makeDef('summit', { id: 'novation-summit', name: 'Summit', version: 'V2' });
export default def;
