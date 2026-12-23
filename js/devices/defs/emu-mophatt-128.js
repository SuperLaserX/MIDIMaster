// E-mu Mo'Phatt (128 voices) (OS 2.26, model number 10). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-mophatt-128', name: "Mo'Phatt (128 voices)", number: 10, channels: 32, digital: true, arp: true, rom: 13,
  doc: 'This editor is for units with 128 voices and 32 MIDI channels (model number 10); those with 64 have their own. Not covered: viewing angle, demo sequences.',
});
