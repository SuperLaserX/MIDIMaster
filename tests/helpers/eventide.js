// Made-up factory presets and ROMs of the Eventide H3000 family for tests.
import { idOf } from '../../js/devices/defs/eventide-h3000-format.js';

/** A program as a factory preset: under number n, with a name. */
export function eventideRecord(program, n, name) {
  const r = Uint8Array.from(program), id = idOf(n); r[0] = id >> 8; r[1] = id & 255; r[2] = r.length >> 8; r[3] = r.length & 255; r[4] = r[5] = 0;
  for (let i = 0; i < 15; i++) r[10 + i] = (name[i] ?? ' ').charCodeAt(0);
  return r;
}
/** ROMs of `banks` 16 KB pages, each page a chain of the records given for it: pages[rom][bank] = [record ...]. */
export const eventideRoms = (pages, banks) => pages.map((rom) => {
  const b = new Uint8Array(banks * 0x4000).fill(255);
  rom.forEach((records, k) => { let at = k * 0x4000; for (const r of [Uint8Array.of(0xaa, 0x55, 0, 8, 0, 0, 0, 0), ...records]) { b.set(r, at); at += r.length; } });
  return b;
});
