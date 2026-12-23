// E-mu Mo'Phatt (64 voices) (OS 2.26, model number 7). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-mophatt', name: "Mo'Phatt", number: 7, channels: 16, digital: false, arp: true, rom: 13,
  doc: 'This editor is for units with 64 voices and 16 MIDI channels (model number 7); those with 128 have their own. Not covered: viewing angle, demo sequences.',
});
