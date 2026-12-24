// DigiTech RP-10 (OS 1.8), a guitar processor with the TSR-12's OS and an analogue preamp in front: the editor from its
// OS; see docs/devices/digitech-rp10.md. The editor itself is digitech-tsr-common.js.
import { makeTsr } from './digitech-tsr-common.js';

export const M = makeTsr({
  id: 'digitech-rp10', name: 'RP-10', kind: 'rp', places: 100, product: 0x43, header: 0xca89, version: (v) => v === 0x0180, firmware: 0x0180,
  os: 'OS 1.8', where: 'MIDI key, first page',
});
export default M.def;
