// TC-Helicon VoiceTone H1 (OS 1.0.00), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('h1', { coverage: 'Edits every value that the program of the pedal uses: the two harmony voices, Humanize, vibrato, equalizer, gate and the levels. A change plays at once. The pedal keeps one sound and has no presets. OS 1.0.00. Checked with the unit\'s own program in an emulator, not on hardware.', notes: ["Never set the tuning reference of the harmony (value 15) above 16: the program stops with most ways of harmony. The editor refuses these values."] });
export const { M, def } = made;
export default def;
