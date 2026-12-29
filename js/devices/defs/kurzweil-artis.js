// Kurzweil Artis, OS 1.31 (docs/devices/kurzweil-artis.md).
import * as N from './kurzweil-artis-names.js';
import { ARTIS } from './kurzweil-sp4-model.js';
import { artisDef } from './kurzweil-artis-def.js';

export const unit = artisDef({
  UNIT: 'Artis', unitId: 'kurzweil-artis', N, M: ARTIS, product: 0x13, os: '1.31', letters: '2.50', organ: 65,
  unitSetup: [
    { name: 'Bank Select', value: '0/32 or 32', where: 'Global button, MIDI', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'Sysex ID', value: 'the device ID set here', where: 'Global button, MIDI', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'Multi button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
});
export default unit.def;
