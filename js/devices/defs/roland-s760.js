// Roland S-760, system 2.24: the sampler of the SP-700's family: the same messages, performances, patches, partials and samples.
// Read from its own system disk, which was run in an emulator (tools/roland/s760); no unit was connected. docs/devices/roland-s760.md.
// The editor itself is roland-sp700.js.
import { makeDef } from './roland-sp700.js';
import * as D from './roland-s760-data.js';
import { diskSamples } from './roland-s760-disk.js';
import { keeper, listsPage, withMarks } from './roland-s760-lists.js';
import { MARK_PAGES } from './roland-s760-marks.js';

export default makeDef({
  id: 'roland-s760', model: 'S-760', D, page: 'its page Volume Dump', where: 'System, menu MIDI, page Volume Dump', controlWhere: 'System, menu MIDI', perByte: 0.0014, segments: 895, pages: [diskSamples],
  sysDump: { keeper, listsPage, labels: { marks: 'Page marks' }, demoMarks: () => [0, 1].reduce((d, k) => withMarks(d, k, MARK_PAGES[k].slice(0, 20)), new Uint8Array(D.REGION.marks.size)), note: 'Templates, volume IDs, quick load lists and page marks come only with a SysDump, which is started on the unit: see the page Lists.' },
  panel: 'Set Exclusive RX to On and Device ID to 1 on its page Volume Dump.',
  coverage: 'Edits every performance with its 32 parts and equalizer, every patch, partial and sample setting, the templates, volume IDs, quick load lists and page marks. Samples as WAV files, both ways, over MIDI, and from and to its floppy disks. Checked with its own system 2.24 in an emulator, not on hardware.',
  midiNotes: ['Notes, velocity, pitch bend, modulation, hold, volume, pan, aftertouch and one more controller, on the channels of the parts.', 'A program change on the channel of a part puts the patch with that program number into it; on the Control Channel it selects a performance.', 'Samples go in and out as MIDI sample dumps, 16 bits.', 'Set on the unit only: the System pages, EQ On and its mode, sampling and wave editing, and loading and saving its disks. Its templates, volume IDs, quick load lists and page marks come with SysDump on its page Volume Dump: see the page Lists.'],
});
