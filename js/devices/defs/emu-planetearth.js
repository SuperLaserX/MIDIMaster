// E-mu Planet Earth (64 voices) (OS 2.26, model number 11). The family module does the work (emu-p2k-common.js; docs/devices/emu-proteus2000.md).
import { p2kDevice } from './emu-p2k-common.js';

export default p2kDevice({
  id: 'emu-planetearth', name: 'Planet Earth', number: 11, channels: 16, digital: false, arp: true, rom: 9,
  doc: 'This editor is for units with 64 voices and 16 MIDI channels (model number 11); those with 128 have their own. Not covered: viewing angle, demo sequences.',
});
