// Roland S-50 (1986), System 2.02: a keyboard sampler with 8 patches, 32 tones and 12-bit samples, four parts and 16 voices. Read from its
// own program, run in an emulator (tools/roland/s50); no unit was connected. It shares its editor with the S-550 (roland-s550-common.js).
//
//   F0 41 dev 18 cmd a a a ...   the messages of the S-550 with three bytes of address and size; places: roland-s50-data.js
//
// Found in its program, and allowed for here: there is no edit buffer, a DT1 changes the memory itself, and the engine reads its settings as
// it plays; it takes messages one after the other without a pause, but on its page Loop it draws the wave for 1.9 seconds after each and
// loses what comes meanwhile; Exclusive and Device ID are saved with a disk and come with it.
import { makeDef } from './roland-s550-common.js';
import * as D from './roland-s50-data.js';
import { sampleActions } from './roland-s50-wav.js';
import { panelPage } from './roland-s50-panel.js';
import { diskSamples } from './roland-s550-disk-page.js';
import { DISK } from './roland-s50-disk.js';

export default makeDef({
  id: 'roland-s50', model: 'S-50', D, sampleActions, where: 'MIDI, 13 Exclusive', setupAt: 'MIDI, page 13 Exclusive', busy: 'Loop', pages: (U) => [panelPage(U), diskSamples(U, DISK)],
  setupMore: 'The S-50 starts with Exclusive Off. A disk that is loaded sets it as it was when the disk was saved: look at it again after a load.',
  adopt: (d) => { const o = Uint8Array.from(d); o[0x0c] = Math.max(12, Math.min(D.KEYTOP, o[0x0c])); return o; }, // (a sample file of the S-550)
  toneNote: 'A tone is a sample with its envelope and LFO. Changes are stored at once.',
  coverage: 'Edits every patch, tone, play and MIDI setting. Samples as WAV files, both ways, over MIDI and with images of its disks and of S-550 disks. Its whole memory goes to and from a disk image over MIDI. Checked with its own System 2.02 in an emulator, not on hardware.',
  midiNotes: ['Notes, velocity, pitch bend, bend range, modulation, volume, hold and aftertouch, on the channels of the parts A to D.', 'Program changes on the channel of a part select its patch. On its page Multi Tone they select its tone.', 'On its page 14 Loop the unit draws the wave after each change and loses other messages. Show another page while you edit here.', 'A complete dump holds the settings. The samples are on the pages Tone and Disk samples, as WAV files.', 'Set on the unit only: Exclusive and Device ID, sampling, and everything with its disks.'],
});
