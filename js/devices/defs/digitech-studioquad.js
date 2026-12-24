// DigiTech Studio Quad (OS 1.01), a multi-effects unit with four inputs and outputs: the editor from its OS; see
// docs/devices/digitech-studioquad.md. The editor itself is digitech-studio-common.js.
import { makeStudio } from './digitech-studio-common.js';

export const M = makeStudio({ id: 'digitech-studioquad', name: 'Studio Quad', kind: 'quad', product: 0x46, header: 0xdb98, version: 0x0101, os: 'OS 1.01' });
export default M.def;
