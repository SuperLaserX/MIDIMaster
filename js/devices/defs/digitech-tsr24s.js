// DigiTech TSR-24S (OS 2.00 to 2.30, with or without the PPC-200 card), also for a TSR-24 with OS 2.02: the editor from its
// OS 2.30; see docs/devices/digitech-tsr24s.md. The editor itself is digitech-tsr-common.js.
import { makeTsr } from './digitech-tsr-common.js';

export const M = makeTsr({
  id: 'digitech-tsr24s', name: 'TSR-24S', kind: 's2', product: 0x40, header: 0xcafa, version: (v) => v >> 8 === 2, firmware: 0x0230,
  os: 'OS 2.00 to 2.30 (TSR-24S, or a TSR-24 with OS 2)', other: 'A TSR-24 with OS 1 has an editor of its own.', tableAt: 0x8577a, where: 'MIDI key',
  functions: ['Not Used', 'Bypass', 'Program Up', 'Program Down', 'Prog List Up', 'Prog List Down', 'Smpl-Trg/Rpt-Hld', 'Tuner', 'Toggle CC'],
});
export default M.def;
