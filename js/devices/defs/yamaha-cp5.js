// Yamaha CP5: performances with four parts, microphone and zones, and the system settings, live over MIDI, from its Data List, manual and program (docs/devices/yamaha-cp5.md).
import { cp5Device } from './yamaha-cp5-device.js';
import { VOICES_CP5, PERFORMANCES_CP5 } from './yamaha-cp5-data.js';
import { cp5Setup } from './yamaha-cp5-setup.js';

export default cp5Device({
  id: 'yamaha-cp5', name: 'CP5', cp5: true, code: 0x10, identity: 0x3f, parts: ['Left 1', 'Right 1', 'Left 2', 'Right 2'], voiceList: VOICES_CP5, presets: PERFORMANCES_CP5, unitSetup: cp5Setup('CP5'),
  coverage: 'Edits the CP5 live: performances with four parts, their pre-amplifiers, modulation effects and power amplifiers, reverb, microphone, backing, controllers and zones, and the system settings with master EQ and compressor. Reads the presets, reads and stores user performances. Checked with its own program in an emulator, not on hardware. User songs and wave files do not go over MIDI.',
});
