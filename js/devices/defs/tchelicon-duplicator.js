// TC-Helicon Duplicator (OS 1.1.00), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('dup', { coverage: 'Edits every value that the program of the pedal uses: the two doubling voices, Humanize, reverb, tone, correction, gate and the levels. A change plays at once. The pedal keeps one sound and has no presets. OS 1.1.00. Checked with the unit\'s own program in an emulator, not on hardware.', notes: ["Never set the reverb style or type (values 138 and 139) above 2: the pedal has three. Higher numbers can stop the program. The editor refuses them."] });
export const { M, def } = made;
export default def;
