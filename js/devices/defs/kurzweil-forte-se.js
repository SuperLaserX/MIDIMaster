// Kurzweil Forte SE (docs/devices/kurzweil-forte.md).
import { FORTE_SE } from './kurzweil-forte-names.js';
import { forteDef } from './kurzweil-forte-def.js';

export const unit = forteDef({
  UNIT: 'Forte SE', unitId: 'kurzweil-forte-se', N: FORTE_SE, os: '2.20', model: [0x42, 1], identity: [1, 0, 0x34, 0x2e, 0x33, 0x37], zones: 8,
  algorithms: (a) => a < 149, gone: ['notes', 'more', 'name', 'gen', 'ctl', 'sw'],
  unitSetup: [
    { name: 'Bank Sel', value: 'Ctl 0/32 or Ctl 32', where: 'Global, MIDI', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysEx Id', value: 'the device ID set here', where: 'Global, MIDI', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'the Multi button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
});
export default unit.def;
