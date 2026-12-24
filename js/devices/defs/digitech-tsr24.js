// DigiTech TSR-24 with OS 1.22: the editor from that OS; see docs/devices/digitech-tsr24.md. The editor itself is
// digitech-tsr-common.js. A TSR-24 with OS 2 is a TSR-24S to MIDI: digitech-tsr24s.js.
import { makeTsr } from './digitech-tsr-common.js';

export const M = makeTsr({
  id: 'digitech-tsr24', name: 'TSR-24', kind: 'v122', product: 0x40, header: 0xca58, version: (v) => v >> 8 === 1, firmware: 0x0122,
  os: 'OS 1.22', other: 'For a TSR-24 with OS 2 use the TSR-24S editor.', tableAt: 0x86328, where: 'MIDI key, Channel',
  functions: ['Not Used', 'Bypass', 'Program Up', 'Program Down', 'Prog List Up', 'Prog List Down', 'Smpl-Trg/Rpt-Hld'],
});
export default M.def;
