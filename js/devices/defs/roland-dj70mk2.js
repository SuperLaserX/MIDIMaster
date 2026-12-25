// Roland DJ-70 MkII (1996), OS 1.02: the DJ-70 with sample tempo (BPM), more phrase memory and SCSI. Read from its own program, run in
// an emulator (tools/roland/dj70); no unit was connected. The editor itself is roland-dj70-common.js; docs/devices/roland-dj70.md.
import { makeDef } from './roland-dj70-common.js';

export default makeDef({
  id: 'roland-dj70mk2', model: 'DJ-70 MkII', bpm: true, two: true, sens: 100, blocks: 60, settle: 900, rest: 40, pause: 40, answer: 2500, lag: 0.15, perByte: 0.00104, names: true, words: 4194304 * 4, chunk: { patch: 16, partial: 32, sample: 128 }, config: 'SYSTEM, MIDI Config',
  coverage: 'Edits every performance, patch, partial and sample setting it takes over MIDI, and the settings of its phrase sequencer. Samples as WAV files, both ways, over MIDI and with images of its disks. Checked with its own OS 1.02 in an emulator, not on hardware.',
});
