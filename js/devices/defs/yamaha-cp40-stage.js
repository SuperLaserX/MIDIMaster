// Yamaha CP40 STAGE: performances with two parts and four zones, and the system settings, live over MIDI, from its own program (docs/devices/yamaha-cp4-stage.md).
import { cp4Device } from './yamaha-cp4-device.js';
import { VOICES_CP40 } from './yamaha-cp4-data.js';

export default cp4Device({
  id: 'yamaha-cp40-stage', name: 'CP40 STAGE', cp40: true, code: 0x1b, identity: 0x4a, parts: ['Main', 'Split / layer'], voiceList: VOICES_CP40,
  coverage: 'Edits the CP40 STAGE live: performances with two parts, 297 voices by name, two insertion effects for each part, reverb, chorus, controllers and zones, and the system settings with master EQ and compressor. Reads and stores the 128 performances. Checked with its own program in an emulator, not on hardware.',
});
