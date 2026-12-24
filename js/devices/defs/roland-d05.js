// Roland D-05 (Boutique): the D-550's patch, with 14 banks; each user bank goes as a whole (roland-d50-common.js).
import { d50 } from './roland-d50-common.js';
import { D50_FAMILY } from './roland-d50.js';
import { withBackupFiles } from './roland-d05-files.js';

export default withBackupFiles(d50({
  id: 'roland-d05', family: D50_FAMILY, model: 'D-05', identity: false, switches: true, panelStore: false, banks: 'select',
  coverage: 'Edits every setting of a D-05 patch, live: patch, two tones, four partials. Selects from all 14 banks. Reads and sends the user banks as a whole, started on the unit: 64 patches, reverb types 17-32. Opens and saves patches, reverb types and sequencer patterns as backup files. Panel only: arpeggiator, system settings. Checked with its own OS 1.07 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Exclusive', value: 'ON', where: 'FUNCTION, (MIDI)', need: 'everything this editor reads and sends.', required: true, more: 'TxEdit also sends each change made on the unit.' },
    { name: 'MIDI CH', value: 'the editor\'s MIDI channel', where: 'FUNCTION, (MIDI)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Program Change', value: 'ON', where: 'FUNCTION, (MIDI)', need: 'Play, Edit, Read names and selecting a user bank.' },
    { name: 'Protect', value: 'OFF', where: 'FUNCTION, (Func)', need: 'Send user bank.' },
  ],
  steps: {
    dump: 'FUNCTION, next page to (B.Dump) (B.Load), F1, ENTER.',
    load: 'FUNCTION, next page to (B.Dump) (B.Load), F2, ENTER.',
    loadOneWay: 'FUNCTION, next page to (B.Dump) (B.Load), hold SHIFT and press F2, ENTER.',
    protect: 'Protect must be OFF (FUNCTION, (Func)).',
  },
}));
