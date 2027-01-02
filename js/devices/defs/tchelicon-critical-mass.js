// TC-Helicon Critical Mass (OS 1.1.01), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('cm', { coverage: 'Edits every value that the program of the pedal uses: the choir with its mixer, the doubling voices, equalizer, reverb, tone, gate and the levels. A change plays at once. The pedal keeps one sound and has no presets. OS 1.1.01. Checked with the unit\'s own program in an emulator, not on hardware.' });
export const { M, def } = made;
export default def;
