// Novation Peak, operating system 2.0. The whole editor is in novation-peak-common.js, shared with the Summit.
// Notes for every byte and message: docs/devices/novation-peak.md.

import { makeDef } from './novation-peak-common.js';

export const { def, internals } = makeDef('peak', { id: 'novation-peak', name: 'Peak', version: '2.0' });
export default def;
