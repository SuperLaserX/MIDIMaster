// Roland RD-2000 EX: the RD-2000 with two sets of piano tones more built in. Its OS 1.01 has the same address map, effects and texts.
// docs/devices/roland-rd800.md
import { rdStage800 } from './roland-rd800-stage.js';
import { RD2000 } from './roland-rd2000.js';

const [more, [, german]] = RD2000.tones;

export default rdStage800({
  ...RD2000, N: 'RD-2000 EX', id: 'rd2000ex', tables: 'rd2000', ex: true, family: 'roland-rd2000ex', kin: ['roland-rd2000'],
  coverage: 'Edits the program that plays: eight zones with tone designers and drawbars, effects for zones 1-4, eight MIDI zones, note voicing. Selects and reads all 300. Checked with its own operating system in an emulator, not on hardware. The German Concert and Essential Uprights tones are not checked.',
  tones: [
    more, ['German Concert', german],
    ['Essential Uprights', '2304~Recital Upright|Pop Studio Pno|Gentle Dream|Parlor Upright|Reso-swell Uprt|Open-Reso|Rock Upright|Reverie Piano|Etude Dreamer|Bright Sky Piano|Open Aire|Faraway Harmony|Parlor Pound|Resonant Closet'],
  ],
});
