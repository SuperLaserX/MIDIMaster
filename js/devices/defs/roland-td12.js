// Roland TD-12 (2005): V-Drums module, 12 pads of a head and a rim. 50 kits, 8 percussion sets, 4 trigger banks, 16 kit chains, 100 user patterns.
// From its own program, OS 1.11. The pages: roland-td-editor.js; docs/devices/roland-td12.md.
import M from './roland-td12-model.js';
import * as P from './roland-td12-pattern.js';
import * as D from './roland-td12-data.js';
import * as T from './roland-td12-translate.js';
import { tdEditor } from './roland-td-editor.js';

export const { def, simulate, dumpSteps, _test } = tdEditor({ os: '1.11', model: [0x00, 0x00, 0x09], eqNote: 'The TD-12 shows these on no page. Which output each belongs to is not known yet.' }, { M, P, D, T });
export default def;
