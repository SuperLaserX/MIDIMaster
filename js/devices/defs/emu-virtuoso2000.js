// E-mu Virtuoso 2000 (OS 2.26, model number 6). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-virtuoso2000', name: 'Virtuoso 2000', number: 6, channels: 32, digital: true, arp: true, rom: 10,
  doc: 'Not covered: viewing angle, demo sequences.',
});
