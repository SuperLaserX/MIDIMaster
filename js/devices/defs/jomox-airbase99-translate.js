// Jomox AirBase 99 kits <-> the shared model (jomox-base-translate.js).
import * as P from './jomox-airbase99-params.js';
import { translator } from './jomox-base-translate.js';

export const { toCommon, fromCommon } = translator({ P, model: 'jomox-airbase', KINDS: ['909', '808', 'CR78', 'JMX'], match: [/909/, /808/, /CR-?78/i, /JMX/] });
