// Yamaha CS6x: voices, drum voices, performances, plug-in voices and the system settings, live over MIDI, from its Data List and manual
// (docs/devices/yamaha-cs6x.md). The phrase clips themselves have no published SysEx layout.
import { cs6xDevice } from './yamaha-cs6x-device.js';
import { WAVES_CS6X, ARPS_CS6X, PRESETS_CS6X } from './yamaha-cs6x-data.js';
import { cs6xSetup } from './yamaha-cs6x-setup.js';

export default cs6xDevice({
  id: 'yamaha-cs6x', name: 'CS6x', code: 0x5c, waves: WAVES_CS6X, arps: ARPS_CS6X, presets: PRESETS_CS6X, keyboard: true, clips: true, scenes: true,
  coverage: 'Edits the CS6x live: voices with four elements, drum voices with 73 keys, performances with their 16 parts, zones and effects, plug-in voices and the system settings; reads and stores the memories, reads the presets while they play. Made from the Yamaha documents, not checked on a unit. Phrase clips are not edited.',
  unitSetup: cs6xSetup('CS6x'),
});
