// Kurzweil K2600 (keyboard and rack), OS 4.11: the K2500's editor (kurzweil-k2500-def.js) with this unit's triples, algorithms,
// outputs, digital settings and General MIDI mode. Its effects are the K2500's, byte for byte.

import * as data from './kurzweil-k2600-data.js';
import * as fx from './kurzweil-k2500-fx.js';
import * as names from './kurzweil-k2600-names.js';
import { k2500Definition } from './kurzweil-k2500-def.js';

export default k2500Definition({
  id: 'kurzweil-k2600', name: 'K2600', version: [4, 1, 1], file: /\.k26$/i, ext: '.K26', data: { ...data, ...fx, ...names },
  coverage: 'Edits the K2600\'s programs (every layer, triple, algorithm and KB3 page), setups, keymaps, KDFX studios and presets, maps, Quick Access banks, Master and MIDI settings (OS 4.11). Songs to and from MIDI files. Samples to and from WAV files. Checked with its own OS in an emulator, not on hardware.',
});
