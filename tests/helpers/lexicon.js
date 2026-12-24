// The ROM presets in the Lexicon LXP-5 and LXP-15 EPROMs, as registers hold them. For tests that compare the editors with them.
import { readZip } from '../../js/core/disk/zip.js';
import { BytesSource } from '../../js/core/disk/source.js';
import { firmware } from './firmware.js';

const UNITS = {
  lxp5: { zip: 'lexicon_lxp-5.zip', length: 0x8000, at: 0x3aa5, size: 57, count: 65 },
  lxp15: { zip: 'Lexicon LXP-15 v2.zip', length: 0x10000, at: 0x42dc, size: 67, count: 128 },
};
/** n => ROM preset n (a new array each time) of an EPROM image. */
export function romOf(key, image) {
  const u = UNITS[key];
  return (n) => image.slice(u.at + n * u.size, u.at + (n + 1) * u.size);
}
/** The same from the firmware archive, or null when it is not here. */
export async function lexiconRom(key) {
  const u = UNITS[key], f = firmware(`Lexicon/${u.zip}`);
  if (!f) return null;
  const z = await readZip(new BytesSource(f[0].bytes, f[0].name));
  for (const e of z.entries) if (e.size === u.length) return romOf(key, await z.read(e));
  return null;
}
