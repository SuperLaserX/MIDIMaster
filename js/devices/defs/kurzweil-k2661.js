// Kurzweil K2661, OS 1.30: the K2500 family's editor (kurzweil-k2500-def.js) with the K2600's triples, algorithms and outputs,
// this unit's own digital outputs and its General MIDI sounds. Its effects are the K2500's, byte for byte; its factory objects are
// the K2600's and more, so it loads that unit's patches as its own.

import * as data from './kurzweil-k2661-data.js';
import * as fx from './kurzweil-k2500-fx.js';
import * as names from './kurzweil-k2661-names.js';
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { k2500Definition } from './kurzweil-k2500-def.js';

export default k2500Definition({
  id: 'kurzweil-k2661', name: 'K2661', version: [1, 3, 0], member: 4, file: /\.k26$/i, ext: '.K26', deviceIds: compatibleIds('kurzweil-k2661'), data: { ...data, ...fx, ...names },
  coverage: 'Edits the K2661\'s programs with every layer, triple, algorithm and KB3 page, setups, keymaps, KDFX studios and presets, maps, Quick Access banks and the Master and MIDI settings, in the unit\'s own words (OS 1.30). Songs with their events, to and from MIDI files. Samples from and to WAV files, new keymaps of them, and object files with their samples.',
});
