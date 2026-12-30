// A made-up drive for the demo and the tests: files with the right start and nothing else in them. They are no sounds.
import { memoryDir } from '../../core/sample/folder.js';
import { KINDS, DMNO_PATCH, fileName, writeName } from './udo-drive-files.js';
import { openFolder } from './udo-drive.js';

const words = (b, at, list) => list.forEach((v, i) => new DataView(b.buffer).setUint32(at + 4 * i, v, true));
export function emptyFile(kind, name = '') {
  const b = new Uint8Array(KINDS[kind].size);
  if (kind === 's6') { words(b, 0x20, [0, 4, 36224, 3200]); words(b, 0x80, [0, 4, 36224, 3200]); }
  if (kind === 'usg') words(b, 0x20, [0, 9, 0, 26048]);
  if (kind === 'xsg') { words(b, 0x20, [0, 9, 52224]); words(b, 0x60, [0, 9, 0, 26048]); words(b, 0x6620, [0, 9, 0, 26048]); }
  if (kind === 'ud4') words(b, 0x20, [0, 2, 0, DMNO_PATCH, 0xfecd4567]);
  if (kind === 'xd4') { words(b, 0x20, [0, 2, 1888, DMNO_PATCH, 0xabcd1234]); for (const at of [0x40, 0x3a0]) words(b, at + 0x20, [0, 2, 0, DMNO_PATCH, 0xfecd4567]); }
  if (KINDS[kind].inner) writeName(b, name); return b;
}
export function demoTree(kinds, fill = (_kind, b) => b) {
  const files = {}; for (const k of kinds) ['a1', 'b1'].forEach((bank, n) => { for (let slot = 1; slot <= 6 - 2 * n; slot++) { const name = `Demo_${bank.toUpperCase()}${slot}`; files[`${KINDS[k].folder}/${bank}/${fileName(k, slot, name)}`] = fill(k, emptyFile(k, name), slot); } }); return files;
}
export const demoDrive = (kinds, label, fill) => openFolder(memoryDir(label, demoTree(kinds, fill)), kinds, { demo: true });
