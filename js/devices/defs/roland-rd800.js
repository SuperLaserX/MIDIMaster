// Roland RD-800 (2014): stage piano. Live sets of four layers with a tone each and four MIDI layers, tone designers, effects for each layer,
// the resonance of the strings. The editor is that of roland-rd800-stage.js. docs/devices/roland-rd800.md
import { rdStage800 } from './roland-rd800-stage.js';

export default rdStage800({
  N: 'RD-800', id: 'rd800', family: 'roland-rd800', own: 'live set', zones: ['Upper 1', 'Upper 2', 'Upper 3', 'Lower'], count: 200,
  systemNote: 'The settings that all live sets share. Heard at once.',
  coverage: 'Edits the live set that plays: four layers with their tone designers, drawbars and effects, four MIDI layers, delay, reverb, equalizer, resonance and note voicing. Selects and reads all 200; the unit stores them itself. Checked with its own operating system in an emulator, not on hardware.',
});
