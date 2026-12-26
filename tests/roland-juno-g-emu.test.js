// The Roland JUNO-G editor against the unit's own OS (2008/12/25): tests/helpers/fantom-emu.js.
import def, { _test as T } from '../js/devices/defs/roland-juno-g.js';
import { fantomEmu } from './helpers/fantom-emu.js';

fantomEmu({
  id: 'jg', def, T, at: {
    zonePage: [0x8c8511b4, 8, 59],
    publish: 0x8c9608b0, changedJob: 0x8c08f910, groupKit: true,
    protect: 0x8cb13816, pcOn: 0x8cb13800, changed: 0x8c092fc0, pcOpens: 0x8c799c40, pcCloses: 0x8c799be0, drawing: [0x8c939d80, 0x8c735d30, 0x8c79a1d0, 0x8c873f90, 0x8c85a170],
    receive: 0x8c95fed0, seek: 0x8ca88230, fileWrite: 0x8ca88180, fileOpen: 0x8c096e90, fileClose: 0x8c096ec0, fileReady: 0x8cd056f0, fileSize: 0xde99e,
  },
});
