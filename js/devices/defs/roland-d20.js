// Roland D-20: the D-10's sound board (tones, timbres, patches, parts, rhythm setup, patterns, rhythm track; the same SysEx map) with a
// second board for an 8-track sequencer and a floppy drive. The editor is d10Family (roland-d10.js). docs/devices/roland-d20.md
//
// The rhythm track at 0C 00 00 is the rhythm track of the D-20's song. The song's eight other tracks have no SysEx: they are recorded
// from MIDI, played by Start and Clock, and saved on disk.
import { d10Family } from './roland-d10.js';

const def = d10Family({
  id: 'roland-d20', model: 'D-20', deviceIds: ['roland-d10', 'roland-d110'],
  unitSetup: [
    { name: 'Exclu Unit#', value: '17', where: 'MIDI, then PAGE until Exclu Unit# shows', need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Display', value: 'no DATA page', where: 'press EXIT', need: 'any answer: it sends none while a DATA page (disk, card, bulk) shows.', required: true },
  ],
  readHint: () => 'The D-20 does not answer while a DATA page shows: press EXIT on it.',
  unitNote: 'The D-20 plays its song, with this rhythm track as the rhythm part. It follows the editor with Clock Mode at MIDI: hold TEMPO and press PAGE until Clock Mode shows, then VALUE. On a RHYTHM page it plays the pattern shown instead; on a DATA page it ignores Start.',
  systemNote: 'The D-20 forgets a tuning set here when it is switched off. MIDI channels, memory protect, tempo and clock mode are only on the unit.',
  coverage: 'Edits the D-20\'s tones, timbres, patches, parts, rhythm setup, rhythm patterns, the song\'s rhythm track and tuning, with the ranges and texts of its own OS (1.12). The song\'s other eight tracks cannot be sent or read over MIDI: the D-20 records them (SEQ, EDIT, External REC takes all channels at once) and keeps them on disk only. Disks and memory cards are used from its panel.',
});
// a full-length track keeps the D-20 busy for about 50 ms, and it loses what comes in that time
def.gapAfter = (b) => (b[0] === 0xf0 && b[1] === 0x41 && b[3] === 0x16 && b[4] === 0x12 && b[5] === 0x0c ? 100 : 0);
export default def;
