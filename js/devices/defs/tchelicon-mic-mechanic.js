// TC-Helicon VoiceTone Mic Mechanic (OS 1.0.03), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('mm', { coverage: 'Edits every value that the program of the pedal uses: delay, reverb, tone, correction, gate and the levels. A change plays at once. The pedal keeps one sound and has no presets. OS 1.0.03. Checked with the unit\'s own program in an emulator, not on hardware.', notes: ["Never set the delay divisions (14 and 15) to 0, 1 or 2 (8, 7 or 6 quarter notes): the program stops. The editor refuses these values."] });
export const { M, def } = made;
export default def;
