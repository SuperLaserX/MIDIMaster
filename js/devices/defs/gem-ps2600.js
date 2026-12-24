// Generalmusic PS2600 (the GPS2600 and GPS3600 run the same OS): gem-wk-common.js.
import { wkUnit } from './gem-wk-common.js';

export default wkUnit({
  model: 'PS2600', word: 'Preset', real: 'Global Preset', style: 'Style Preset', pads: false, bassFollow: true, outs: false, polarity: false, soundShift: 16,
  coverage: 'Edits the user sounds, user presets and global settings. A new sound takes its wave from a user sound: the PS2600\'s own sounds and wave list are in a memory that no OS file holds. Styles and songs travel as whole dumps. Not covered: user sounds 113 to 128 of a bank. Checked with its OS in an emulator, not on a PS2600.',
});
