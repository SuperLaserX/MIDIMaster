// Kurzweil K2500 (keyboard and rack), OS 5.01: programs, setups, keymaps, KDFX studios and presets, effects, maps, Quick
// Access and Master. The family's definition is in kurzweil-k2500-def.js.

import * as data from './kurzweil-k2500-data.js';
import * as fx from './kurzweil-k2500-fx.js';
import * as names from './kurzweil-k2500-names.js';
import { k2500Definition } from './kurzweil-k2500-def.js';

export default k2500Definition({
  id: 'kurzweil-k2500', name: 'K2500', version: [5, 0, 1], file: /\.k25$/i, ext: '.K25', data: { ...data, ...fx, ...names },
  coverage: 'Edits the K2500\'s programs with every layer, algorithm and KB3 page, setups, keymaps, KDFX studios and presets, effects, maps, Quick Access banks and the Master and MIDI settings, in the unit\'s own words (OS 5.01). Songs with their events, to and from MIDI files. Samples from and to WAV files, new keymaps of them, and object files with their samples.',
});
