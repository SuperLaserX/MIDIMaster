// Roland MT-32. The whole editor is la() in roland-la-common.js; here is what the MT-32 has of its own (docs/devices/roland-mt32.md).
import { la } from './roland-la-common.js';
import { MT_A, MT_B, MT_R, MT_PCM_USE } from './roland-la-fw.js';

export default la({
  id: 'roland-mt32', model: 'MT-32', rom: 'mt', lcd: 20, keyRange: false, keys: 64,
  deviceIds: [],
  names: [MT_A, MT_B, [], MT_R],
  waves: MT_PCM_USE.map((n, i) => `${i + 1}${n ? ` (${n})` : ''}`),
  prefer: () => 1,
  systemNote: 'The MT-32 keeps nothing you send when it is switched off. Send your sounds again after switching it on.',
  coverage: 'Edits the MT-32\'s tones, patches, eight parts, rhythm setup and system settings (OS 1.0.7). The MT-32 forgets everything at power off: keep your sounds in a dump or the Head Library. Checked with its own OS in an emulator, not on hardware.',
});
