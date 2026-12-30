// Yamaha CP50: performances with two parts and zones, and the system settings, live over MIDI, from its Data List and manual (docs/devices/yamaha-cp5.md).
import { cp5Device } from './yamaha-cp5-device.js';
import { VOICES_CP50, PERFORMANCES_CP50 } from './yamaha-cp5-data.js';
import { cp5Setup } from './yamaha-cp5-setup.js';

export default cp5Device({
  id: 'yamaha-cp50', name: 'CP50', cp5: false, code: 0x11, identity: 0x40, parts: ['Left', 'Right'], voiceList: VOICES_CP50, presets: PERFORMANCES_CP50, unitSetup: cp5Setup('CP50'),
  coverage: 'Edits the CP50 live: performances with two parts, their pre-amplifiers and modulation effects, reverb, backing, controllers and zones, and the system settings with master EQ and compressor. Reads presets, reads and stores user performances. Made from the Yamaha documents, not checked with its program or on a unit. User songs and wave files do not go over MIDI.',
});
