// Generalmusic PS2600 (the GPS2600 and GPS3600 run the same OS): gem-wk-common.js.
import { wkUnit } from './gem-wk-common.js';

export default wkUnit({
  model: 'PS2600', word: 'Preset', real: 'Global Preset', style: 'Style Preset', pads: false, bassFollow: true, analogOut: false,
  coverage: "Edits the user sounds, user presets and global settings. The PS2600's own sounds and its list of waves are in a memory that no OS file holds: a new sound takes its wave from a user sound. Styles and songs travel as whole dumps. Checked with the PS2600's OS in an emulator, not on a PS2600.",
});
