// Roland RD-2000 (2017): stage piano. Programs of eight zones for its own tones and eight for MIDI instruments, V-Piano tones, tone designers,
// effects for the first four zones. The editor is that of roland-rd800-stage.js. docs/devices/roland-rd800.md
import { rdStage800 } from './roland-rd800-stage.js';

/** What the RD-2000 and the RD-2000 EX share. */
export const RD2000 = {
  N: 'RD-2000', id: 'rd2000', family: 'roland-rd2000', kin: ['roland-rd2000ex'], own: 'program', zones: Array.from({ length: 8 }, (_, i) => `Zone ${i + 1}`), count: 300,
  // S11-S17 are in the OS without a name; bank LSB 17 is the expansion "German Concert"
  tones: [
    ['V-Piano, not in the manual', `2058~${Array.from({ length: 7 }, (_, i) => `V-Piano tone ${i + 11}`).join('|')}`],
    ['German Concert (expansion)', '2176~German Concert|Bold Grand|Calm Focus|Open Warm|Open Warm 2|Studio Pop|Studio Rock|Ballad Warm|Bright & Clear|Feelin\' Hopping|Short Stick|Quiet Phrase|Bright Baby|Deep Open|Presence|Water Piano|Low Lifted Cncrt'],
  ],
  kinds: { vpiano: [[2058, 7]] },
  systemNote: 'The settings that all programs share. Heard at once.',
  coverage: 'Edits the program that plays: eight zones with their tone designers and drawbars, effects for zones 1-4, eight MIDI zones, delay, reverb, equalizer, resonance and note voicing. Selects and reads all 300; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
};

export default rdStage800(RD2000);
