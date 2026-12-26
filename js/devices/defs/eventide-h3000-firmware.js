// The factory presets of the Eventide H3000 / H3000SE / H3500, read from the ROMs of the user's unit ("Load from firmware"): the unit
// sends them only one at a time from its panel. No preset data is in here.
//
// The OS sees the ROMs in sockets 2-5 as 16 KB pages and reads them in the order bank 0 of each socket, bank 1 of each socket, ...
// A page that starts with AA 55 begins a chain of modules: identifier (2), length (2, with the header), sum, flags, 2 spare; FFFF ends it.
// A module may run on into the next pages. A factory preset is a module that holds a whole program under the identifier of its number.
// Some numbers are there more than once with other data: the first counts. So the order of the ROMs matters, and it is found by the
// names the unit shows (the file names only say which order to try first).
import { idOf, numberOf } from './eventide-h3000-format.js';

const PAGE = 0x4000, BANKS = 16, HEAD = Uint8Array.from('H3KP', (c) => c.charCodeAt(0));
const LONGEST = 352, SHORTEST = 0x60;
const w16 = (d, o) => (d[o] << 8) | d[o + 1];
const nameIn = (r) => String.fromCharCode(...r.subarray(10, 25)).replace(/\0/g, ' ').trimEnd();

/** The modules of some 16 KB pages in the order given: [identifier, bytes]. */
function modules(pages) {
  const out = []; let i = 0;
  while (i < pages.length) {
    let p = pages[i++]; if (p[0] !== 0xaa || p[1] !== 0x55) continue;
    for (let at = 0; at + 8 <= PAGE;) {
      const id = w16(p, at), n = w16(p, at + 2); if (id === 0xffff || n < 8) break;
      if (at + n < PAGE) { out.push([id, p.subarray(at, at + n)]); at += n; continue; }
      let rest = at + n - PAGE; // it ends in a later page, where the chain goes on
      while (rest > PAGE && i < pages.length) { i++; rest -= PAGE; }
      if (i >= pages.length) break;
      p = pages[i++]; at = rest;
    }
  }
  return out;
}
/** The pages as the OS goes through them, for ROMs in this order of their sockets. */
const pagesOf = (roms) => Array.from({ length: BANKS }, (_, b) => roms.filter((r) => (b + 1) * PAGE <= r.length).map((r) => r.subarray(b * PAGE, (b + 1) * PAGE))).flat();
/** Is this the ROM with the OS? It holds the list of the pages and no presets. */
const TABLE = [0xe0, 0, 0xc0, 0, 0xc1, 0];
const isSystem = (b) => { for (let i = b.indexOf(TABLE[0]); i >= 0; i = b.indexOf(TABLE[0], i + 1)) if (TABLE.every((v, k) => b[i + k] === v)) return true; return false; };
const chained = (b) => pagesOf([b]).some((p) => p[0] === 0xaa && p[1] === 0x55);
/** Every order of `k` of the ROMs, the likely one first. */
function* orders(list, k) { if (!k) { yield []; return; } for (let i = 0; i < list.length; i++) for (const rest of orders(list.filter((_, x) => x !== i), k - 1)) yield [list[i], ...rest]; }

/** Factory presets of a model from ROM files [{ name, bytes }], or null when they are not all there. names: number -> the name the unit shows; algs: its algorithms. */
export function presetsIn(files, { names, algs }) {
  const socket = (f) => Number(/rom[ _-]?(\d)/i.exec(f.name ?? '')?.[1] ?? 9);
  const roms = files.filter(({ bytes: b }) => b.length >= 2 * PAGE && b.length <= BANKS * PAGE && b.length % PAGE === 0 && !isSystem(b) && chained(b))
    .sort((a, b) => socket(a) - socket(b)).slice(0, 5).map((f) => f.bytes);
  for (let k = Math.min(4, roms.length); k; k--) for (const order of orders(roms, k)) {
    const found = new Map(); let wrong = false;
    for (const [id, r] of modules(pagesOf(order))) {
      const n = numberOf(id); if (n === null || found.has(n) || !names.has(n) || r[5] || r.length < SHORTEST || r.length > LONGEST || !algs.includes(r[8])) continue;
      if (nameIn(r) !== names.get(n)) { wrong = true; break; }
      found.set(n, r);
    }
    if (!wrong && found.size === names.size) return join([...found].sort((a, b) => a[0] - b[0]).map(([, r]) => r));
  }
  return null;
}
/** The records one after another, behind a mark: what is kept in the Branch Library. */
export function join(records) {
  const out = new Uint8Array(HEAD.length + records.reduce((n, r) => n + r.length, 0)); out.set(HEAD); let at = HEAD.length;
  for (const r of records) { out.set(r, at); at += r.length; }
  return out;
}
/** Number -> program, from what `join` made; null when it is something else or damaged. */
export function split(bytes) {
  if (!bytes || !HEAD.every((v, i) => bytes[i] === v)) return null;
  const out = new Map();
  for (let at = HEAD.length; at < bytes.length;) {
    const n = w16(bytes, at + 2), number = numberOf(w16(bytes, at));
    if (!(n >= SHORTEST && n <= LONGEST) || at + n > bytes.length || number === null || idOf(number) !== w16(bytes, at)) return null;
    out.set(number, bytes.slice(at, at + n)); at += n;
  }
  return out.size ? out : null;
}
