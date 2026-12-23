// Factory packs of devices that have no editor yet, by file extension: read by importers.js. Every patch keeps its
// whole file (packs/common.js) and its settings in the file's own words; nothing is translated.

import * as Q from './waldorf-quantum.js';
import * as W from './groove-3rdwave.js';

export { PackSet, originalFile } from './common.js';

const READERS = { qpat: Q.importQuantumPatch, qpre: Q.importQuantumPatch, wtrs: Q.importWtrs, map: Q.importMap, pro: W.importPro, pgdata: W.importPgdata, wt: W.importWt };
export const PACK_FILE = /\.(qpat|qpre|wtrs|map|pro|pgdata|wt)$/i;
const AUDIO = /\.(wav|aiff?)$/i;

/** A 3rd Wave multisample: a .bin, told from disk images and firmware by its first bytes. */
export const isMultisample = (b) => String.fromCharCode(...b.subarray(0, 11)) === 'W3_MSAMPLE_';

/** Read one pack file: {patches, samples, streamed, report}. */
export function importPackFile(name, bytes, pack, opts) {
  if (isMultisample(bytes)) return W.importMultisample(bytes, name, pack, opts);
  return READERS[/\.([^.]+)$/.exec(name)[1].toLowerCase()](bytes, name, pack, opts);
}

/** Files in reading order: archives and samples, then wavetables, then the patches that use them (stable). */
export function packOrder(list, nameOf = (f) => f.name) {
  const rank = (n) => (/\.zip$/i.test(n) ? 0 : AUDIO.test(n) ? 1 : /\.(wtrs|wt)$/i.test(n) ? 2 : PACK_FILE.test(n) ? 3 : 1);
  return list.map((f, i) => [rank(nameOf(f)), i, f]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}
