// Korg Grandstage X: its favorites file (GSXnnnn.FAV, saved and loaded by the unit itself in KORG/GrandstageX on a USB
// drive). A "Korg" container (korg-cp-files.js) with one block, a GsxFavoriteList: product name, then the favorites in
// slot order (10 banks of 10), each an ObjectInfo and a whole Performance. A change keeps every other byte.

import * as PB from './korg-modwave-pb.js';
import { createFiles } from './korg-cp-files.js';
import { M } from './korg-grandstagex-model.js';

const C = createFiles({ product: 'Grandstage X', version: '1.5.0', types: [], bundleExt: '.FAV' });
const LIST = 'GsxFavoriteList.Gx';
const open = (bytes) => {
  const c = C.readBlocks(bytes);
  if (!c || c.blocks.length !== 1 || c.info.payload_info?.[0]?.type !== 'GsxFavoriteList') return null;
  try { return { header: c.header, list: PB.decode(c.blocks[0], LIST) }; } catch { return null; }
};
export const isFavorites = (bytes) => !!open(bytes);
/** The favorites of a file, in slot order: [{name, slot, data (the Favorite page's)}]; [] for another file. */
export function favoritesOf(bytes) {
  const f = open(bytes);
  if (!f) return [];
  return (f.list.item || []).map((x, slot) => (x.performance ? { slot, name: String(x.performance.name || x.info?.name || '').trim() || `Favorite ${slot + 1}`, data: M.pack('perf', PB.encode(x.performance), x.info ? PB.encode(x.info) : new Uint8Array(0)) } : null)).filter(Boolean);
}
/** The file with the favorite of one slot replaced; the slot keeps its own place in the list. */
export function replaceFavorite(bytes, slot, data) {
  const f = open(bytes);
  const x = f?.list.item?.[slot];
  const u = M.unpack(data);
  if (!x || !u || u.kind !== 'perf') throw new Error('Not a favorite, or not a favorites file.');
  x.performance = PB.decode(Uint8Array.from(u.msg), 'Performance.Gx');
  if (x.info) { x.info.name = String(x.performance.name || x.info.name || ''); PB.edited(x.info); }
  PB.edited(f.list, x);
  return C.writeBlocks(f.header, [PB.encode(f.list)]);
}
export const slotText = (i) => `${Math.floor(i / 10) + 1}-${(i % 10) + 1}`;
