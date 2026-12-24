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
  coverage: `Edits the Alpha Base Mk II's kits live, every setting of the eleven instruments, reverb, delay and pans, names them and stores them in its memory; edits its patterns with accents, pitch, Roll/Flam, shuffle, lengths and the first Edit Lock of a step. It sends a kit or pattern only when started on its panel, and a pattern is stored there. Multi kits, settings, samples, and the second and third Edit Lock are only on the unit. Checked against its OS running in an emulator, not on hardware.`,
});
