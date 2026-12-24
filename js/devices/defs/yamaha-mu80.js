// Yamaha MU80 Tone Generator (V1.12): queue row 86. The MU family's editor for the units with two part groups (yamaha-xg-mu-editor.js)
// with the MU80's own tables. docs/devices/yamaha-mu80.md.

import * as data from './yamaha-mu80-data.js';
import { muEditor } from './yamaha-xg-mu-editor.js';

const { def, _test } = muEditor({
  name: 'MU80', family: 'yamaha-mu80', data, romFile: "the MU80's program ROM (512 KB)",
  insertName: 'Distortion', insertPart: 'Dist Part', eqType5: 'Classic',
  // the parts' and drum setups' bytes mean the same there; the effects' do not (another LFO table)
  relatives: ['yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
  identity: null, // it does not answer an identity request
  drumTime: '70 s',
});
export default def;
export { _test };
