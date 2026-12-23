// E-mu PX-7 (Command Station OS 2.00). The Proteus 2000 family's module does the work (emu-p2k-common.js; docs/devices/emu-commandstation.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-px7', name: 'PX-7', number: 24, cs: true, channels: 32, digital: true, arp: true, rom: 19,
  doc: 'Not covered: the notes of patterns and songs, viewing angle, demo sequences.',
});
