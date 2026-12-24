// E-mu Audity 2000 (OS 2.01, model number 2). The Proteus 2000 family's module does the work (emu-p2k-common.js; docs/devices/emu-audity2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-audity2000', name: 'Audity 2000', number: 2, a2k: true, channels: 16, digital: true, arp: true, rom: 3,
  doc: 'Not covered: viewing angle, demo sequences.',
});
