// The Roland Fantom-X editor against the unit's own OS 2.10: tests/helpers/fantom-emu.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-x.js';
import { fantomEmu } from './helpers/fantom-emu.js';

fantomEmu({
  id: 'fx', def, T, at: {
    zonePage: [0x8c9137e4, 8, 59],
    publish: 0x8c6c6ac0, changedJob: 0x8c08eee0, groupKit: true,
    protect: 0x8cf9b316, pcOn: 0x8cf9b300, changed: 0x8c0925e0, pcOpens: 0x8c83b840, pcCloses: 0x8c83b7e0, librarianOpens: 0x8c8022e0, drawing: [0x8cdf5250, 0x8c766600, 0x8c83ba30, 0x8c938590],
    receive: 0x8c6c60e0, seek: 0x8cf0ed20, fileWrite: 0x8cf0ec70, fileOpen: 0x8c096550, fileClose: 0x8c096580, fileReady: 0x8d18b790, fileSize: 0xde938,
  },
});
