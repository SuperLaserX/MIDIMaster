// Generalmusic WK6 / WK8 LE: gem-wk-common.js.
import { wkUnit } from './gem-wk-common.js';

export default wkUnit({
  model: 'WK8', word: 'Performance', real: 'Real Perf.', style: 'Style Perf.', pads: true, bassFollow: false, outs: true, polarity: true,
  coverage: 'Edits the user sounds, user performances and global settings. A new sound takes its wave from a user sound: the WK8\'s own sounds and wave list are in a memory that no OS file holds. Styles and songs travel as whole dumps. Checked with its OS in an emulator, not on a WK8.',
});
