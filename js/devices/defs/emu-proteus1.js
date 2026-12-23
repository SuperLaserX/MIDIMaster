// E-mu Proteus/1 and 1 XR: the family module does the work (emu-proteus-common.js; docs/devices/emu-proteus1.md).
import { proteusDevice } from './emu-proteus-common.js';
import { MODELS } from './emu-proteus-models.js';

export default proteusDevice(MODELS[1]);
