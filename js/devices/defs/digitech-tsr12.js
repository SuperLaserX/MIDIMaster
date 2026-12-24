// DigiTech TSR-12 (OS 1.52): the editor from its OS; see docs/devices/digitech-tsr12.md. The editor itself is
// digitech-tsr-common.js.
import { makeTsr } from './digitech-tsr-common.js';

export const M = makeTsr({
  id: 'digitech-tsr12', name: 'TSR-12', kind: 't12', product: 0x42, header: 0xca78, version: (v) => v >> 8 === 1, firmware: 0x0152,
  os: 'OS 1.52', mixersAt: 0x82f37, where: 'Utility key, MIDI',
  functions: ['Not Used', 'Bypass', 'Program Up', 'Program Down', 'Prog List Up', 'Prog List Down', 'Smpl-Trg/Rpt-Hld'],
});
export default M.def;
