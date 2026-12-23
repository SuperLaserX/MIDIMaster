// E-mu XL-7 (Command Station OS 2.00). The Proteus 2000 family's module does the work (emu-p2k-common.js; docs/devices/emu-commandstation.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-xl7', name: 'XL-7', number: 13, cs: true, channels: 32, digital: true, arp: true, rom: 14,
  doc: 'Not covered: the notes of patterns and songs, viewing angle, demo sequences.',
});
