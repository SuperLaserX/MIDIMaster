// Roland D-50: roland-d50-common.js with the D-50's panel steps. No request or store command reaches its memory.
import { d50 } from './roland-d50-common.js';

export const D50_FAMILY = ['roland-d50', 'roland-d550', 'roland-d05'];
const HOLD = 'hold DATA TRANSFER while pressing the button under';
export default d50({
  id: 'roland-d50', family: D50_FAMILY, model: 'D-50', identity: false, switches: false, panelStore: false, banks: 'panel',
  coverage: 'Edits every setting of a D-50 patch: patch, two tones, four partials. Changes are heard at once. The 64 patches and reverb types 17-32 are read and sent as one memory, started on the unit. Reverb types 17-32 can be edited in that copy: decay, high decay, pre-delay, early reflections and diffusion of a reverb, times and gains of a delay, raw values of the others. Checked against the D-50\'s own OS 1.04 to 2.22 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Exclu', value: 'ON', where: 'MIDI, page MIDI-3', need: 'everything this editor reads and sends.', required: true, more: 'Off as shipped. P-Dump works too.' },
    { name: 'MIDI CH', value: 'the editor\'s MIDI channel', where: 'MIDI, page MIDI-1 (OS 1: BasicCH)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Prog.C', value: 'ON', where: 'MIDI, page MIDI-3', need: 'Play, Edit and Read names.' },
    { name: 'Protect', value: 'OFF', where: 'TUNE/FUNCTION', need: 'Send memory.' },
  ],
  steps: {
    dump: 'DATA TRANSFER, the button under (B.Dump), ENTER.',
    load: 'DATA TRANSFER, the button under (B.Load), ENTER.',
    loadOneWay: `DATA TRANSFER, then ${HOLD} (B.Load), ENTER.`,
    protect: 'Protect must be OFF (TUNE/FUNCTION).',
  },
});
