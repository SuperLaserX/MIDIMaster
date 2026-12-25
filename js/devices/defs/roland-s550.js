// Roland S-550 (1987), System 1.13. Read from its own program, run in an emulator (tools/roland/s550); no unit was connected.
// The editor itself is roland-s550-common.js; docs/devices/roland-s550.md.
import { makeDef } from './roland-s550-common.js';

export default makeDef({
  id: 'roland-s550', model: 'S-550',
  coverage: 'Edits every patch, tone, play and MIDI setting of both blocks. Samples as WAV files, both ways, over MIDI and with images of its disks and of S-50 disks. A block goes to and from a disk image over MIDI. Checked with its own System 1.13 in an emulator, not on hardware.',
});
