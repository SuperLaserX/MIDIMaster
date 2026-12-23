// E-mu Proteus 1000 (OS 2.26, model number 21). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-proteus1000', name: 'Proteus 1000', number: 21, channels: 16, digital: false, arp: true, rom: 4,
  doc: 'Not covered: viewing angle, demo sequences.',
});
