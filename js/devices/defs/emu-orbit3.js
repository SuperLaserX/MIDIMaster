// E-mu Orbit-3 (OS 2.26, model number 16). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-orbit3', name: 'Orbit-3', number: 16, channels: 32, digital: true, arp: true, rom: 67,
  doc: 'Not covered: viewing angle, demo sequences.',
});
