// E-mu Xtreme Lead-1 (128 voices) (OS 2.26, model number 9). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-xtremelead1-128', name: 'Xtreme Lead-1 (128 voices)', number: 9, channels: 32, digital: true, arp: true, rom: 7,
  doc: 'This editor is for units with 128 voices and 32 MIDI channels (model number 9); those with 64 have their own. Not covered: viewing angle, demo sequences.',
});
