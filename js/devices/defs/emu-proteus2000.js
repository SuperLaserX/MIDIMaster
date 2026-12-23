// E-mu Proteus 2000 (OS 2.26). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-proteus2000', name: 'Proteus 2000', number: 3, channels: 32, digital: true, arp: false, rom: 4,
  doc: 'Not covered: viewing angle, demo sequences.',
});
