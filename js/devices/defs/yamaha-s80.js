// Yamaha S80: the CS6x's engine with 88 keys, more waves and control sliders, without phrase clips (docs/devices/yamaha-cs6x.md).
import { cs6xDevice } from './yamaha-cs6x-device.js';
import { WAVES_S80, ARPS_S80, PRESETS_S80 } from './yamaha-cs6x-data.js';
import { cs6xSetup } from './yamaha-cs6x-setup.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { modularHost, PLG_ENGINES } from './yamaha-plg-board.js';

const def = cs6xDevice({
  id: 'yamaha-s80', name: 'S80', code: 0x5e, waves: WAVES_S80, arps: ARPS_S80, presets: PRESETS_S80, keyboard: true, slider: true, power: 2,
  coverage: 'Edits the S80 live: voices with four elements, drum voices with 73 keys, performances with their 16 parts, zones and effects, plug-in voices and the system settings; reads and stores the memories, reads the presets while they play. Made from the Yamaha documents, not checked on a unit. For a PLG100-XG board: Show all engines, under the name of the unit.',
  unitSetup: cs6xSetup('S80'),
});

// the plug-in boards whose messages it passes on
const host = modularHost(def.format, 'S80');
def.engines = PLG_ENGINES;
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'S80', host), 'S80', host), 'S80', host), 'S80', host), 'S80', host);
