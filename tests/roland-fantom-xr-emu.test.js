// The Roland Fantom-XR editor against the unit's own OS 2.02: tests/helpers/fantom-emu.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-xr.js';
import { fantomEmu } from './helpers/fantom-emu.js';

fantomEmu({
  id: 'fxr', def, T, at: {
    publish: 0x8c557e40, changedJob: 0x8c08ed50, groupKit: false,
    protect: 0x8c92baa6, pcOn: 0x8c92ba90, changed: 0x8c092440, pcOpens: 0x8c6acfe0, pcCloses: 0x8c6acf90, librarianOpens: 0x8c68d9d0,
    drawing: [0x8c6ad170, 0x8c7482d0, 0x8c614b50, 0x8c68dba0, 0x8c59f7b0, 0x8c59f8c0],
    receive: 0x8c557460, seek: 0x8c8a0a30, fileWrite: 0x8c8a0980, fileOpen: 0x8c096320, fileClose: 0x8c096350, fileReady: 0x8cb18db0, fileSize: 0xde938,
  },
});
