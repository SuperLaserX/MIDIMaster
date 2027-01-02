// TC-Helicon VoiceTone C1 (OS 1.0.04), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('c1', { coverage: 'Edits every value that the program of the pedal uses: the pitch correction, HardTune and gender. A change plays at once. The pedal keeps one sound and has no presets. OS 1.0.04. Checked with the unit\'s own program in an emulator, not on hardware.' });
export const { M, def } = made;
export default def;
