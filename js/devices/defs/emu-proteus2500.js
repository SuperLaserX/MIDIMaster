// E-mu Proteus 2500 (Command Station OS 2.00). The Proteus 2000 family's module does the work (emu-p2k-common.js; docs/devices/emu-commandstation.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-proteus2500', name: 'Proteus 2500', number: 15, cs: true, channels: 32, digital: true, arp: true, rom: 17, controllers: [91, 93],
  doc: 'Not covered: the notes of patterns and songs, viewing angle, demo sequences.',
});
