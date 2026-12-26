// The Roland Fantom-Xa editor against the unit's own OS 1.05: tests/helpers/fantom-emu.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-xa.js';
import { fantomEmu } from './helpers/fantom-emu.js';

fantomEmu({
  id: 'fxa', def, T, at: {
    zonePage: [0x8c8f1794, 8, 59],
    publish: 0x8c6e6330, changedJob: 0x8c08cb10, groupKit: true,
    protect: 0x8cb201f6, changed: 0x8c08f920, librarianOpens: 0x8c837020, librarianCloses: 0x8c836fe0, drawing: [0x8c7cd060, 0x8c909910],
    request: 0x8c0a7230, saver: 0x8c0a2620, seek: 0x8ca97720, fileWrite: 0x8ca97670, fileOpen: 0x8c0930e0, fileClose: 0x8c093110, fileReady: 0x8ccdee60, fileSize: 0xde938,
  },
});
