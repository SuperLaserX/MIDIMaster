// The factory presets in an ART Multiverb Alpha 2 or Alpha 2 SE EPROM image, packed as the unit keeps them: per bank a list of
// Uint8Array (the Alpha 2 has one bank). For tests that compare the editor with the unit's own firmware.
import { readZip } from '../../js/core/disk/zip.js';
import { BytesSource } from '../../js/core/disk/source.js';
import { firmware } from './firmware.js';

const word = (b, a) => b[a] | (b[a + 1] << 8);
export function romPresets(image, packedLength) {
  if (image.length === 0x10000) { // pointers B32B, image page C000-FFFF at 8000
    const at = (a) => a - 0x8000 + 0xc000;
    return [Array.from({ length: 115 }, (_, n) => { const p = at(word(image, at(0xb32b) + 2 * n)), d = image.slice(p, p + 96); return d.slice(0, packedLength(d)); })];
  }
  return [0, 1, 2, 3].map((b) => { // page 7 + b at A000: name, count, pointers, lengths
    const at = (a) => a - 0xa000 + (7 + b) * 0x2000, h = at(0xa000), list = at(word(image, h + 3)), len = at(word(image, h + 5));
    return Array.from({ length: image[h + 2] }, (_, n) => { const p = at(word(image, list + 2 * n)); return image.slice(p, p + image[len + n]); });
  });
}
export async function artRom(zip, packedLength) {
  const f = firmware(`ART/${zip}`);
  if (!f) return null;
  const z = await readZip(new BytesSource(f[0].bytes, f[0].name));
  for (const e of z.entries) { const b = await z.read(e); if (b.length === 0x10000 || b.length === 0x20000) return romPresets(b, packedLength); }
  return null;
}
export const ALPHA2_ZIP = 'ART_MULTIVERB_alpha2_EPROM_Firmware_v2.02.zip';
export const ALPHA2SE_ZIP = 'ART_alpha2_se_EPROM_Firmware_v103_27c1001.zip';
