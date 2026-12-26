// The Roland Fantom-S editor against the unit's own OS 1.09: tests/helpers/fantom-emu.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-s.js';
import { fantomEmu } from './helpers/fantom-emu.js';

fantomEmu({
  id: 'fs', def, T, at: {
    zonePage: [0x8c78c3ac, 7, 59],
    publish: 0x8c64d2f0, changedJob: 0x8c093400, groupKit: true,
    protect: 0x8ccd1e36, changed: 0x8c0961b0, librarianOpens: 0x8c865f40, librarianCloses: 0x8c865f00, drawing: [0x8c809e70, 0x8c7a6ea0],
    request: 0x8c0b09e0, saver: 0x8c0ac080, seek: 0x8cc53aa0, fileWrite: 0x8cc539c0, fileOpen: 0x8c09a9c0, fileClose: 0x8c09a9f0, fileReady: 0x8ce8da00, fileSize: 0xde938,
  },
});
