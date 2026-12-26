// Roland S-550 (1987), System 1.13. Read from its own program, run in an emulator (tools/roland/s550); no unit was connected.
// The editor itself is roland-s550-common.js; docs/devices/roland-s550.md.
import { makeDef } from './roland-s550-common.js';
import * as D from './roland-s550-data.js';
import { sampleActions } from './roland-s550-wav.js';
import { toneFrom50 } from './roland-s550-disk.js';
import { panelPage } from './roland-s550-panel.js';
import { diskSamples } from './roland-s550-disk-page.js';

export default makeDef({
  id: 'roland-s550', model: 'S-550', D, sampleActions, where: 'MIDI, Message', setupAt: 'MIDI, page Message', busy: 'Sampling', pages: (U) => [panelPage(U), diskSamples(U)],
  adopt: (d, from) => (from === 'S-50' ? toneFrom50(d) : d), // (a sample file of the S-50)
  toneNote: 'A tone is a sample with its filter, envelopes and LFO. Changes are stored at once.',
  midiNotes: ['Notes, velocity, pitch bend, bend range, modulation, volume, hold and aftertouch, on the channels of the parts A to H.', 'Program changes on the channel of a part select its patch.', 'A complete dump holds the settings. The samples are on the pages Tone and Disk samples, as WAV files.', 'Set on the unit only: Exclusive and Device ID, sampling, and everything with its disks.'],
  coverage: 'Edits every patch, tone, play and MIDI setting of both blocks. Samples as WAV files, both ways, over MIDI and with images of its disks and of S-50 disks. A block goes to and from a disk image over MIDI. Checked with its own System 1.13 in an emulator, not on hardware.',
});
