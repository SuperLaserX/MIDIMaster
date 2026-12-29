// E-mu MK-6: a keyboard of the Proteus 2000 family, from E-mu's "Proteus Family SysEx 2.2" only (docs/devices/emu-p2kkeyboards.md). The
// family's module does the work (emu-p2k-common.js, M.kb).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-mk6', name: 'MK-6', kb: true, channels: 16, digital: false, arp: true, rom: 13, // (rom: of the demo unit; the real ones are read)
  doc: 'Not covered: viewing angle, demo sequences.',
});
