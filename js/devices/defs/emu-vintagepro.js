// E-mu Vintage Pro (OS 2.26, model number 22). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-vintagepro', name: 'Vintage Pro', number: 22, channels: 32, digital: true, arp: true, rom: 18,
  doc: 'Not covered: viewing angle, demo sequences.',
});
