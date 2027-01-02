// TC-Helicon VoiceTone Harmony Singer (OS 1.0.03), a pedal without presets; see docs/devices/tchelicon-singles.md. All of it is in tchelicon-singles.js.
import { makeSingle } from './tchelicon-singles.js';

const made = makeSingle('hs', { coverage: 'Edits every value that the program of the pedal uses: the two harmony voices, Humanize, reverb, tone, gate and the levels. A change plays at once. The pedal keeps one sound and has no presets. OS 1.0.03. Checked with the unit\'s own program in an emulator, not on hardware.', notes: ["Never set the tuning reference of the harmony (value 10) above 16: the program stops with most ways of harmony. The editor refuses these values.", "Never set a Humanize style (values 44 and 45) or a reverb style or type (values 94 and 95) above 2: the pedal has three. Higher numbers can stop the program. The editor refuses them."] });
export const { M, def } = made;
export default def;
