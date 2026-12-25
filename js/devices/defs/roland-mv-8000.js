// The Roland MV-8000: roland-mv8000-def.js.
import { mvDef } from './roland-mv8000-def.js';

export default mvDef({ unit: 'MV-8000', ports: { input: /MV-?8000/i, output: /MV-?8000/i } });
