// The editor of the Jomox Alpha Base Mk II: a drum machine with an analog kick and membrane drum, six samplers through analog
// filters, two sampling instruments (X1, X2), a four-operator FM voice, reverb and delay; 128 kits, 64 patterns of up to 64
// steps. From its OS, run in an emulator (tools/jomox/alphabase.mjs); docs/devices/jomox-alphabase-mk2.md.
import * as M from './jomox-alphabase-mk2-memory.js';
import * as X from './jomox-alphabase-mk2-params.js';
import * as T from './jomox-alphabase-mk2-translate.js';
import { simulate } from './jomox-alphabase-mk2-sim.js';
import { editorOf } from './jomox-alphabase-common.js';

export default editorOf({
  NAME: 'Alpha Base Mk II', LOCK: 'Edit Lock', M, X, T, simulate,
  kitsNote: ' It sends them as they were last kept with Shift/Cancel and Step 1.',
  coverage: 'Edits and stores the Alpha Base Mk II\'s kits, live. Edits patterns (first Edit Lock only). Start each kit or pattern transfer on the unit\'s panel; patterns are stored there. Not covered: multi kits, settings, samples, Edit Locks 2 and 3. Checked with its own OS in an emulator, not on hardware.',
});
