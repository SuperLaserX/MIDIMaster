// Yamaha CS6R: the CS6x as a rack, without keyboard, zones and scenes (docs/devices/yamaha-cs6x.md).
import { cs6xDevice } from './yamaha-cs6x-device.js';
import { WAVES_CS6X, ARPS_CS6X, PRESETS_CS6X } from './yamaha-cs6x-data.js';
import { cs6xSetup } from './yamaha-cs6x-setup.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { modularHost, PLG_ENGINES } from './yamaha-plg-board.js';

const def = cs6xDevice({
  id: 'yamaha-cs6r', name: 'CS6R', code: 0x5d, waves: WAVES_CS6X, arps: ARPS_CS6X, presets: PRESETS_CS6X, clips: true,
  coverage: 'Edits the CS6R live: voices with four elements, drum voices with 73 keys, performances with their 16 parts and effects, plug-in voices and the system settings; reads and stores the memories, reads the presets while they play. Made from the Yamaha documents, not checked on a unit. Phrase clips are not edited. For a PLG100-XG board: Show all engines, under the name of the unit.',
  unitSetup: cs6xSetup('CS6R'),
});

// the plug-in boards whose messages it passes on
const host = modularHost(def.format, 'CS6R');
def.engines = PLG_ENGINES;
export default withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(def, 'CS6R', host), 'CS6R', host), 'CS6R', host), 'CS6R', host), 'CS6R', host);
