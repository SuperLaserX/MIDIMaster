// Jomox AirBase 99 (jomox-base.js); docs/devices/jomox-airbase99.md has the details.
import * as P from './jomox-airbase99-params.js';
import { toCommon, fromCommon } from './jomox-airbase99-translate.js';
import { baseEditor } from './jomox-base.js';

const { def, _test } = baseEditor({ P, ID: 'jomox-airbase99', NAME: 'AirBase 99', OS: '1.15', FILE: 'its OS update (airbs115.hex) or EPROM images', toCommon, fromCommon });
export { _test };
export default def;
