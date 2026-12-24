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
  coverage: `Edits the Alpha Base's kits live, every setting of the eleven instruments, reverb, delay and pans, names them and stores them in its memory; edits its patterns with accents, pitch, Roll/Flam, shuffle, lengths and P-Locks. It sends a kit or pattern only when started on its panel, and a pattern is stored there. Multi kits, settings and samples are only on the unit. The Mk II has its own editor. Checked against its OS running in an emulator, not on hardware.`,
});
