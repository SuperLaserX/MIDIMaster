// Roland Jupiter-80: the editor of roland-jupiter-common.js with what its own OS 2.11 holds. docs/devices/roland-jupiter80.md

import * as FW from './roland-jupiter80-fw.js';
import { jupiterEditor } from './roland-jupiter-common.js';

export const MODEL = [0x00, 0x00, 0x55];
export const { def, _test } = jupiterEditor({
  id: 'roland-jupiter80', N: 'Jupiter-80', MODEL, family: 0x55, os: '2.11', FW,
  knobs: { card: 'Knobs E1 to E4', names: ['E1', 'E2', 'E3', 'E4'], parts: [0, 1, 2, 3] },
  likes: ['roland-jupiter50'],
});
export default def;
