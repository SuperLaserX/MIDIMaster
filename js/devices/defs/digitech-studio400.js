// DigiTech Studio 400 (OS 2.01), a multi-effects unit with four inputs and outputs: the editor from its OS; see
// docs/devices/digitech-studio400.md. The editor itself is digitech-studio-common.js.
import { makeStudio } from './digitech-studio-common.js';

export const M = makeStudio({ id: 'digitech-studio400', name: 'Studio 400', kind: 's400', product: 0x47, header: 0xdc73, version: 0x0201, os: 'OS 2.01' });
export default M.def;
