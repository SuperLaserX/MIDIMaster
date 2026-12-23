// Roland D-05 (Boutique): the D-550's patch, with 14 banks; each user bank goes as a whole (roland-d50-common.js).
import { d50 } from './roland-d50-common.js';
import { D50_FAMILY } from './roland-d50.js';

export default d50({
  id: 'roland-d05', family: D50_FAMILY, model: 'D-05', identity: false, switches: true, panelStore: false, banks: 'select',
  coverage: 'Edits every setting of a D-05 patch: patch, two tones, four partials. Changes are heard at once. Selects from all 14 banks. The user banks are read and sent as a whole, started on the unit: 64 patches and reverb types 17-32. Reverb types 17-32 can be edited in that copy: decay, high decay, pre-delay, early reflections and diffusion of a reverb, times and gains of a delay, raw values of the others. The step sequencer, arpeggiator and system settings are panel only. Checked against the D-05\'s own OS 1.07 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Exclusive', value: 'ON', where: 'FUNCTION, (MIDI)', need: 'everything this editor reads and sends.', required: true, more: 'TxEdit also sends each change made on the unit.' },
    { name: 'MIDI CH', value: 'the editor\'s MIDI channel', where: 'FUNCTION, (MIDI)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Program Change', value: 'ON', where: 'FUNCTION, (MIDI)', need: 'Play, Edit, Read names and choosing a user bank.' },
    { name: 'Protect', value: 'OFF', where: 'FUNCTION, (Func)', need: 'Send user bank.' },
  ],
  steps: {
    dump: 'FUNCTION, next page to (B.Dump) (B.Load), F1, ENTER.',
    load: 'FUNCTION, next page to (B.Dump) (B.Load), F2, ENTER.',
    loadOneWay: 'FUNCTION, next page to (B.Dump) (B.Load), hold SHIFT and press F2, ENTER.',
    protect: 'Protect must be OFF (FUNCTION, (Func)).',
  },
});
