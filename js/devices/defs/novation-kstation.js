// Novation K-Station, OS 2.1: see novation-station-common.js and docs/devices/novation-kstation.md.

import { stationDefinition } from './novation-station-common.js';

export default stationDefinition({
  id: 'novation-kstation', name: 'K-Station', model: 0x41, version: [0x11, 0x01], kbd: true,
  unitSetup: [
    { name: 'Mem Protect', value: 'OFF', where: 'MENUS, keypad 7 (Global), then the PAGE buttons; change it with the DATA knob', need: 'Store and Store settings.',
      more: 'On from the factory. Press WRITE while the Global menu is shown to keep it off after power off.' },
  ],
});
