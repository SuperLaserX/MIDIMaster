// Roland DJ-70 (1992), OS 1.04. Read from its own program, run in an emulator (tools/roland/dj70); no unit was connected.
// The editor itself is roland-dj70-common.js; docs/devices/roland-dj70.md.
import { makeDef } from './roland-dj70-common.js';

export default makeDef({
  id: 'roland-dj70', model: 'DJ-70', bpm: false, two: false, sens: 50, blocks: 44, settle: 6500, rest: 100, pause: 600, answer: 6000, lag: 2.8, perByte: 0.00104, names: false, words: 4194304 * 4, chunk: { patch: 32, partial: 51, sample: 128 }, config: 'SYSTEM, MIDI Config',
  coverage: 'Edits every performance, patch, partial and sample setting it takes over MIDI, and the settings of its phrase sequencer. Samples as WAV files, both ways, over MIDI and with images of its disks. Checked with its own OS 1.04 in an emulator, not on hardware.',
});
