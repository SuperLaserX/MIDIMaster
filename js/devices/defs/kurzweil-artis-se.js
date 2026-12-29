// Kurzweil Artis SE, OS 1.11: the Artis's editor with its own sounds and product number (docs/devices/kurzweil-artis.md).
import * as N from './kurzweil-artis-se-names.js';
import { ARTIS_SE } from './kurzweil-sp4-model.js';
import { artisDef } from './kurzweil-artis-def.js';

export const unit = artisDef({
  UNIT: 'Artis SE', unitId: 'kurzweil-artis-se', N, M: ARTIS_SE, product: 0x17, os: '1.11', letters: '2.50', organ: 33,
  unitSetup: [
    { name: 'BankSel', value: '0/32 or 32', where: 'Global button', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysexID', value: 'the device ID set here', where: 'Global button', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'Multi button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
});
export default unit.def;
