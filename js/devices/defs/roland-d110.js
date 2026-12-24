// Roland D-110. The whole editor is la() in roland-la-common.js; here is what the D-110 has of its own (docs/devices/roland-d110.md).
import { la, AT } from './roland-la-common.js';
import { D110_A, D110_B, D110_R, PCM1, PCM2 } from './roland-la-fw.js';

const three = (n) => String(n).padStart(3, '0');

export default la({
  id: 'roland-d110', model: 'D-110', rom: 'd110', d110: true, lcd: 32, keyRange: true, deviceIds: ['roland-d10', 'roland-d20'],
  names: [D110_A, D110_B, [], D110_R],
  waves: [...PCM1, ...PCM2].map((n, i) => `${three(i + 1)} ${n}`),
  prefer: (img) => ([...img.keys()].some((a) => (a >= AT.patches && a < AT.tones) || (a >= AT.system + 0x17 && a < AT.system + 0x21)) ? 1.6 : 0.8),
  unitSetup: [
    { name: 'Exclu Unit#', value: '17', where: 'SYSTEM, then GROUP up three times', need: 'everything this editor reads and sends.', required: true, more: '17 from the factory: device ID 10 (hex). For another number set the device ID on this page to it.' },
  ],
  systemNote: 'Memory protect, control channel, exclusive unit number and overflow are only on the unit (SYSTEM).',
  coverage: 'Edits the D-110\'s tones, timbres, patches, rhythm setup and tuning (OS 1.13). Reads and writes the internal memory. Not covered: a memory card (panel only). Checked with its own OS in an emulator, not on hardware.',
});
