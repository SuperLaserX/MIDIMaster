// Roland RD-2000 (2017): stage piano. Programs of eight zones for its own tones and eight for MIDI instruments, V-Piano tones, tone designers,
// effects for the first four zones. The editor is that of roland-rd800-stage.js. docs/devices/roland-rd800.md
import { rdStage800 } from './roland-rd800-stage.js';

export default rdStage800({
  N: 'RD-2000', id: 'rd2000', family: 'roland-rd2000', own: 'program', zones: Array.from({ length: 8 }, (_, i) => `Zone ${i + 1}`), count: 300,
  systemNote: 'The settings that all programs share. Heard at once.',
  coverage: 'Edits the program that plays: eight zones with their tone designers and drawbars, effects for zones 1-4, eight MIDI zones, delay, reverb, equalizer, resonance and note voicing. Selects and reads all 300; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
});
