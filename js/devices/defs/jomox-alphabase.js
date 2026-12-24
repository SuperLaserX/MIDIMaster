// The editor of the first Jomox Alpha Base. Its OS keeps a kit and a pattern in the Mk II's layout and takes the same
// controllers; it has no Noise Volume, one P-Lock a step, no kit number in a pattern, and its own product byte. Checked
// against its own OS in an emulator (tools/jomox/alphabase.mjs); docs/devices/jomox-alphabase.md.
import { M, X } from './jomox-alphabase-layout.js';
import { translatorOf } from './jomox-alphabase-mk2-translate.js';
import { simulatorOf } from './jomox-alphabase-mk2-sim.js';
import { editorOf } from './jomox-alphabase-common.js';

export default editorOf({
  NAME: 'Alpha Base', LOCK: 'P-Lock', M, X, T: translatorOf('jomox-alphabase'), simulate: simulatorOf(M, X, { seqAll: false }).simulate,
  // DumpAllSeq of its OS gives up after three patterns, wrong ones among them (docs/devices/jomox-alphabase.md)
  seqAll: false,
  kitsNote: ' It sends them as they were last kept with Shift/Cancel and Step 1.',
  coverage: 'Edits and stores the Alpha Base\'s kits, live. Edits patterns with P-Locks. Start each kit or pattern transfer on the unit\'s panel; patterns are stored there. Not covered: multi kits, settings, samples. The Mk II has its own editor. Checked with its own OS in an emulator, not on hardware.',
});
