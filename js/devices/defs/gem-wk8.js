// Generalmusic WK6 / WK8 LE: gem-wk-common.js.
import { wkUnit } from './gem-wk-common.js';

export default wkUnit({
  model: 'WK8', word: 'Performance', real: 'Real Perf.', style: 'Style Perf.', pads: true, bassFollow: false, analogOut: true,
  coverage: "Edits the user sounds, user performances and global settings. The WK8's own sounds and its list of waves are in a memory that no OS file holds: a new sound takes its wave from a user sound. Styles and songs travel as whole dumps. Checked with the WK8's OS in an emulator, not on a WK8.",
});
