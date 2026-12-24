// Jomox JazBase: the AirBase 99's board with its own OS 1.01 and samples (jomox-base.js); docs/devices/jomox-jazbase.md
// has the details. Its messages are the AirBase's to the byte, unit number and all.
import * as P from './jomox-jazbase-params.js';
import { baseEditor } from './jomox-base.js';
import { translator } from './jomox-base-translate.js';

const { toCommon, fromCommon } = translator({ P, model: 'jomox-jazbase', KINDS: ['SP0', 'SP1', 'SP2', 'SP3'], match: [/\bSP0\b/, /\bSP1\b/, /\bSP2\b/, /\bSP3\b/] });
/** Only sample starts tell a JazBase from an AirBase, which leaves their place in the memory unused. */
function prefer(msgs) {
  const n = msgs.map(P.parse).filter((w) => w?.data).reduce((sum, w) => sum + w.data.filter((v, i) => v && w.at + i >= P.START_AREA && w.at + i < P.START_AREA + 5 * P.KITS).length, 0);
  return n && n < 640 ? 2 : 1; // more than half of the 1280 set: memory never used, not starts
}
const { def, _test } = baseEditor({ P, ID: 'jomox-jazbase', NAME: 'JazBase', OS: '1.01', FILE: 'its OS file (JAZBS101.HEX) or EPROM images', toCommon, fromCommon, prefer });
export { _test };
export default def;
