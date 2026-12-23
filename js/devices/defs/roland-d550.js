// Roland D-550: roland-d50-common.js; the rack takes a store command and keeps three switches in the patch.
import { d50 } from './roland-d50-common.js';
import { D50_FAMILY } from './roland-d50.js';

export default d50({
  id: 'roland-d550', family: D50_FAMILY, model: 'D-550', identity: false, switches: true, chaseInDual: true, panelStore: true, banks: 'panel',
  coverage: 'Edits every setting of a D-550 patch: patch, two tones, four partials. Changes are heard at once, and Store writes an internal patch. The 64 patches and reverb types 17-32 are also read and sent as one memory, started on the unit. Reverb types 17-32 can be edited in that copy: decay, high decay, pre-delay, early reflections and diffusion of a reverb, times and gains of a delay, raw values of the others. Checked against the D-550\'s own OS 1.00 to 1.02 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Exclu', value: 'ON', where: 'MIDI, then >> to page MIDI-3', need: 'everything this editor reads and sends.', required: true, more: 'Off as shipped. P-Dump also sends each patch you select on the panel.' },
    { name: 'MIDICH', value: 'the editor\'s MIDI channel', where: 'MIDI, page MIDI-1', need: 'everything this editor reads and sends.', required: true },
    { name: 'Prog.C', value: 'ON', where: 'MIDI, then >> to page MIDI-3', need: 'Play, Edit, Store and Read names.' },
    { name: 'Protect', value: 'OFF', where: 'TUNE', need: 'Send memory.' },
  ],
  steps: {
    dump: 'DATA TRANSFER, [ Bulk Dump ], ENTER, ENTER.',
    load: 'DATA TRANSFER, > to [ Bulk Load ], ENTER, ENTER.',
    loadOneWay: 'DATA TRANSFER, > to [ Bulk Load ], hold DATA TRANSFER while pressing ENTER, then ENTER.',
    protect: 'Protect must be OFF (TUNE).',
  },
});
