// Yamaha S80: the CS6x's engine with 88 keys, more waves and control sliders, without phrase clips (docs/devices/yamaha-cs6x.md).
import { cs6xDevice } from './yamaha-cs6x-device.js';
import { WAVES_S80, ARPS_S80, PRESETS_S80 } from './yamaha-cs6x-data.js';
import { cs6xSetup } from './yamaha-cs6x-setup.js';

export default cs6xDevice({
  id: 'yamaha-s80', name: 'S80', code: 0x5e, waves: WAVES_S80, arps: ARPS_S80, presets: PRESETS_S80, keyboard: true, slider: true, power: 2,
  coverage: 'Edits the S80 live: voices with four elements, drum voices with 73 keys, performances with their 16 parts, zones and effects, plug-in voices and the system settings; reads and stores the memories, reads the presets while they play. Made from the Yamaha documents, not checked on a unit.',
  unitSetup: cs6xSetup('S80'),
});
