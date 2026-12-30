// Yamaha CP4 STAGE: performances with three parts and four zones, and the system settings, live over MIDI, from its own program (docs/devices/yamaha-cp4-stage.md).
import { cp4Device } from './yamaha-cp4-device.js';
import { VOICES_CP4 } from './yamaha-cp4-data.js';

export default cp4Device({
  id: 'yamaha-cp4-stage', name: 'CP4 STAGE', cp40: false, code: 0x1a, identity: 0x49, parts: ['Main', 'Layer', 'Split'], voiceList: VOICES_CP4,
  coverage: 'Edits the CP4 STAGE live: performances with three parts, 433 voices by name, two insertion effects for each part, reverb, chorus, controllers and zones, and the system settings with master EQ and compressor. Reads and stores the 128 performances. Checked with its own program in an emulator, not on hardware.',
});
