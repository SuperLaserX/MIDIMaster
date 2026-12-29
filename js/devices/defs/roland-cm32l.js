// Roland CM-32L (also LAPC-I and the LA half of the CM-64). The whole editor is la() in roland-la-common.js (docs/devices/roland-mt32.md).
import { la, AT, TONE } from './roland-la-common.js';
import { MT_A, MT_B, MT_R, CM_R, CM_PCM_USE } from './roland-la-fw.js';

/** A dump whose tones use the second wave bank, which the MT-32 does not have. */
const ownWaves = (img) => [...img].some(([a, v]) => v > 1 && a >= AT.tone && a < AT.tone + 8 * TONE && ((a - AT.tone) % TONE) > 13 && ((a - AT.tone) % TONE - 14) % 58 === 4);

export default la({
  id: 'roland-cm32l', model: 'CM-32L', rom: 'mt', deviceId: false, lcd: 0, keyRange: true,
  deviceIds: ['roland-mt32'],
  names: [MT_A.map((n) => (n === 'Honkytonk' ? 'HonkyTonk' : n)), MT_B, [], [...MT_R, ...CM_R]],
  waves: CM_PCM_USE.map((n, i) => `${i + 1}${n ? ` (${n})` : ''}`),
  prefer: (img) => (ownWaves(img) ? 1.5 : 0.9),
  systemNote: 'The CM-32L keeps nothing you send when it is switched off. Send your sounds again after switching it on.',
  coverage: 'Edits the tones, patches, eight parts, rhythm setup and system settings of the CM-32L (OS 1.02). Also the LAPC-I and the LA part of the CM-64 and, by its manual, of the CM-500 (modes A, B and D). The unit forgets everything at power off: keep your sounds in a dump or the Head Library. Checked with its own OS in an emulator, not on hardware.',
});
