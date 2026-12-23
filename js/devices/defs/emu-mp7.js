// E-mu MP-7 (Command Station OS 2.00). The Proteus 2000 family's module does the work (emu-p2k-common.js; docs/devices/emu-commandstation.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-mp7', name: 'MP-7', number: 14, cs: true, channels: 32, digital: true, arp: true, rom: 15,
  doc: 'Not covered: the notes of patterns and songs, viewing angle, demo sequences.',
});
