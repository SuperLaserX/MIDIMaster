// Novation A-Station, OS 2.1: the K-Station's engine as a rack module. See novation-station-common.js and
// docs/devices/novation-kstation.md.

import { stationDefinition } from './novation-station-common.js';

export default stationDefinition({
  id: 'novation-astation', name: 'A-Station', model: 0x40, version: [0x11, 0x02], kbd: false,
  unitSetup: [
    { name: 'Memory protect', value: 'Off (LED lit)', where: 'MODE until UTILITY is lit, then + (UNPROTECT)', need: 'Store and Store settings.',
      more: 'On from the factory. The LED above and to the right of the FUNCTION switch lights while writing is allowed.' },
  ],
});
