// E-mu Planet Earth (128 voices) (OS 2.26, model number 12). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-planetearth-128', name: 'Planet Earth (128 voices)', number: 12, channels: 32, digital: true, arp: true, rom: 9,
  doc: 'This editor is for units with 128 voices and 32 MIDI channels (model number 12); those with 64 have their own. Not covered: viewing angle, demo sequences.',
});
