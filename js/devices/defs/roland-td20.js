// Roland TD-20 (2004): V-Drums module, 15 pads of a head and a rim. 50 kits, 8 percussion sets, 4 trigger banks, 16 kit chains, 100 user patterns.
// From its own program, OS 1.10. The pages: roland-td-editor.js; docs/devices/roland-td20.md.
import M from './roland-td20-model.js';
import * as P from './roland-td20-pattern.js';
import * as D from './roland-td20-data.js';
import * as T from './roland-td20-translate.js';
import { tdEditor } from './roland-td-editor.js';

export const { def, simulate, dumpSteps, _test } = tdEditor({ os: '1.10', model: [0x00, 0x7a] }, { M, P, D, T });
export default def;
