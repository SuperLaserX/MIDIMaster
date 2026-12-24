// Roland MT-100: the sound board of an MT-32 (OS 2.0.3) behind a sequencer that passes MIDI IN on to it but nothing back. The whole editor is
// la() in roland-la-common.js (docs/devices/roland-mt100.md).
import { la } from './roland-la-common.js';
import { MT_A, MT_B, MT_R, MT_PCM_USE } from './roland-la-fw.js';

/** What the sound board holds after switching on, read from its OS. */
const POWER = {
  tune: 74,
  parts: [[68, 7], [48, 8], [95, 7], [78, 8], [41, 4], [3, 10], [110, 0], [122, 14]], // tone number, pan
  rhythm: [[35, 0, 7], [36, 0, 7], [37, 10, 6], [38, 1, 7], [39, 11, 8], [40, 5, 6], [41, 4, 11], [42, 6, 6], [43, 4, 11], [44, 29, 6], [45, 3, 8], [46, 7, 6], [47, 3, 8], [48, 2, 3], [49, 8, 6], [50, 2, 3], [51, 9, 8], [54, 22, 9], [56, 12, 7], [60, 18, 2], [61, 19, 4], [62, 13, 8], [63, 14, 9], [64, 15, 10], [65, 16, 7], [66, 17, 5], [67, 20, 2], [68, 21, 2], [69, 27, 9], [70, 24, 4], [71, 26, 9], [72, 25, 9], [73, 28, 10], [75, 23, 12]], // key, rhythm sound, pan
};

const def = la({
  id: 'roland-mt100', model: 'MT-100', rom: 'mt', deviceId: false, lcd: 0, keyRange: true, power: POWER,
  deviceIds: ['roland-mt32', 'roland-cm32l'],
  names: [MT_A, MT_B, [], MT_R],
  waves: MT_PCM_USE.map((n, i) => `${i + 1}${n ? ` (${n})` : ''}`),
  reverbs: ['Room', 'Hall', 'Plate', 'Tap delay', '5', '6', '7', '8', 'OFF'],
  reverbHelp: 'Types 5 to 8 and OFF are in the unit\'s software but not in Roland\'s manual.',
  prefer: () => 0.7,
  systemNote: 'The MT-100 keeps nothing you send when it is switched off: use Send everything after switching it on.',
  coverage: 'Edits the tones, patches, eight parts, rhythm setup and system settings of the MT-100\'s sound board (OS 2.0.3). Not covered: sequencer, songs. The unit cannot send its settings and forgets them at power off: keep your sounds as files or in the Head Library. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'THRU', value: 'ON', where: 'Hold {stop} STOP and press BEAT/MEAS, then FWD to THRU', need: 'everything this editor sends.', required: true, more: 'ON from the factory. The sequencer in the MT-100 passes MIDI IN on to the sounds.' },
    { name: 'EXCL', value: 'ON', where: 'In the same list', need: 'everything but notes and program changes.', required: true, more: 'ON from the factory. OFF cuts the start and end off SysEx messages.' },
  ],
});
def.link = ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: 'The MT-100 does not send its sound settings: its MIDI OUT carries the sequencer.' });
def.linkNeeds = { reply: 'a unit that sends its settings, which the MT-100 does not' };
export default def;
