// Roland JUPITER-50: the editor of roland-jupiter-common.js with what its own OS 1.11 holds. docs/devices/roland-jupiter50.md

import * as FW from './roland-jupiter50-fw.js';
import { jupiterEditor } from './roland-jupiter-common.js';

export const MODEL = [0x00, 0x00, 0x63];
export const { def, _test } = jupiterEditor({
  id: 'roland-jupiter50', N: 'Jupiter-50', MODEL, family: 0x63, os: '1.11', FW,
  // two knobs, kept in the places the JUPITER-80 has for E1 and E2. A knob can change any of the four parts
  knobs: { card: 'Knobs C1 and C2', names: ['C1', 'C2', 'E3', 'E4'], parts: Array.from({ length: 16 }, (_, v) => v) },
  hidden: [[/^rcontrol$/, /^Knob E[34]|^Motion/]],
  // 54 sectors of 64 KB x 3.5 s, about 54 s to clear them first, 1,761,869 words x 1.024 ms = 2047 s (the longest times of the JUPITER-80's flash)
  store: { writeS: 2100 },
  likes: ['roland-jupiter80'],
});
export default def;
