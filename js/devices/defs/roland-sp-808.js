// The Roland SP-808: roland-sp808-def.js.
import { sp808Def } from './roland-sp808-def.js';

export default sp808Def({ model: 'sp-808', unit: 'SP-808', ports: { input: /SP-?808(?!ex)/i, output: /SP-?808(?!ex)/i } });
