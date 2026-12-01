// The EX5 performance bulk map from a parameter sweep in Performance mode (tools/yamaha/ex5live.py sweep with
// re/ex5/live/perf_params.json -> re/ex5/live/sweep_perf.json): for each Table 1 / Table 2 address, the bulk byte it
// lands on (common: 10 00 00, 132 bytes; part: 3p 00 00, 126 bytes) and its bit field. Width from the firmware
// descriptor's range (PERF_COMMON / PERF_PART), position from the bits that change between the values 0 and 1 (or
// the lowest bit that changes). Names from the data list (re/ex5/live/pc_tables.json).
//   node tools/yamaha/ex5_perf_gen.mjs  -> js/devices/defs/yamaha-ex-perf-map.js
import { readFileSync, writeFileSync } from 'node:fs';
import { PERF_COMMON, PERF_PART } from '../../js/devices/defs/yamaha-ex-fw.js';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
// --datalist: the map from the data list's Table 8 / 9 order (packed fields right-aligned, the first listed highest,
// as in the voice; checked against the bits the 128 factory performances use), until the sweep has run
const DATALIST = process.argv.includes('--datalist');
const res = DATALIST ? {} : JSON.parse(readFileSync(`${ROOT}re/ex5/live/sweep_perf.json`, 'utf8'));
// the part block's edited flags: any part parameter change sets bit 7 of part bytes 11 and 12 (as in the voice edit
// buffer); they are not the parameter's own bits
for (const [k, r] of Object.entries(res)) {
  if (!k.startsWith('pp_')) continue;
  for (const v of Object.keys(r)) if (Array.isArray(r[v])) r[v] = r[v].filter(([i, a, b]) => !((i === 11 || i === 12) && (a ^ b) === 0x80));
}
// [index, byte, shift, bits] from Tables 8 / 9
const DL_COMMON = [
  ...Array.from({ length: 12 }, (_, i) => [i, i, 0, 7]), [0x0c, 12, 0, 7], [0x0d, 13, 0, 7], [0x0e, 14, 0, 1], [0x0f, 15, 0, 7],
  ...Array.from({ length: 12 }, (_, i) => [0x10 + i, 16 + i, 0, 8]), [0x1c, 28, 0, 16], [0x1d, 29, 0, 8], [0x1e, 30, 0, 16], [0x1f, 31, 0, 8],
  [0x20, 32, 0, 7], [0x21, 33, 0, 7], [0x23, 35, 0, 7], [0x24, 36, 0, 16], [0x25, 37, 0, 8], [0x26, 38, 0, 16], [0x27, 39, 0, 8],
  [0x28, 40, 0, 16], [0x29, 41, 0, 8], [0x2a, 42, 0, 16], [0x2b, 43, 0, 8], ...Array.from({ length: 8 }, (_, i) => [0x2c + i, 44 + i, 0, 8]),
  [0x34, 52, 0, 7], [0x35, 53, 0, 7], [0x36, 54, 0, 7], [0x37, 55, 0, 3],
  [0x3b, 59, 4, 4], [0x3c, 59, 0, 4], [0x3d, 60, 0, 7], [0x3e, 61, 4, 4], [0x3f, 61, 0, 4], [0x40, 62, 0, 7], [0x41, 63, 4, 4], [0x42, 63, 0, 4], [0x43, 64, 0, 7],
  [0x44, 65, 0, 7], [0x45, 66, 4, 4], [0x46, 66, 0, 4], [0x47, 67, 0, 7], [0x48, 68, 0, 7], [0x49, 69, 4, 4], [0x4a, 69, 0, 4], [0x4b, 70, 0, 7],
  [0x4c, 71, 0, 7], [0x4d, 72, 4, 4], [0x4e, 72, 0, 4], [0x4f, 73, 0, 7], [0x50, 74, 0, 7], [0x51, 75, 4, 4], [0x52, 75, 0, 4], [0x53, 76, 7, 1], [0x54, 76, 0, 7],
  ...[0, 1, 2, 3, 4, 5].flatMap((k) => [[0x55 + 4 * k, 77 + 3 * k, 0, 7], [0x56 + 4 * k, 78 + 3 * k, 4, 4], [0x57 + 4 * k, 78 + 3 * k, 0, 4], [0x58 + 4 * k, 79 + 3 * k, 0, 7]]),
  [0x6d, 95, 7, 1], [0x6e, 95, 0, 7], [0x6f, 96, 6, 1], [0x70, 96, 5, 1], [0x71, 96, 4, 1], [0x72, 96, 0, 4], [0x73, 97, 0, 7], [0x74, 98, 0, 7], [0x75, 99, 0, 8],
  ...Array.from({ length: 12 }, (_, i) => [0x76 + i, 100 + i, 0, 7]), [0x82, 112, 0, 1], [0x83, 113, 0, 8],
  ...Array.from({ length: 12 }, (_, i) => [0x84 + i, 114 + i, 0, 7]), [0x90, 126, 0, 1], [0x91, 127, 0, 7], [0x92, 128, 0, 7], [0x93, 129, 0, 7], [0x94, 130, 0, 7], [0x95, 131, 0, 7],
];
const DL_PART = [
  [0x00, 0, 0, 7], [0x01, 1, 0, 7], [0x02, 2, 0, 7], [0x03, 3, 3, 1], [0x04, 3, 1, 2], [0x05, 3, 0, 1], [0x06, 4, 0, 8],
  ...Array.from({ length: 12 }, (_, i) => [0x07 + i, 5 + i, 0, 7]), [0x13, 17, 5, 1], [0x14, 17, 4, 1], [0x15, 17, 1, 1], [0x16, 17, 0, 1],
  ...Array.from({ length: 6 }, (_, i) => [0x17 + i, 18 + i, 0, 7]), ...Array.from({ length: 0x4a }, (_, i) => [0x1d + i, 24 + i, 0, 8]),
  [0x67, 98, 0, 7], [0x68, 99, 0, 7], [0x69, 100, 0, 4], [0x6a, 101, 6, 1], [0x6b, 101, 5, 1], [0x6d, 101, 0, 4],
  ...Array.from({ length: 5 }, (_, i) => [0x6e + i, 102 + i, 0, 7]), [0x73, 107, 6, 1], [0x74, 107, 5, 1], [0x75, 107, 0, 5], [0x76, 108, 0, 7], [0x77, 109, 0, 7],
  ...Array.from({ length: 13 }, (_, i) => [0x78 + i, 110 + i, 0, 7]),
  ...Array.from({ length: 8 }, (_, i) => [0x85 + i, 123, 7 - i, 1]), ...Array.from({ length: 8 }, (_, i) => [0x8d + i, 124, 7 - i, 1]), ...Array.from({ length: 6 }, (_, i) => [0x95 + i, 125, 5 - i, 1]),
];
const tables = JSON.parse(readFileSync(`${ROOT}re/ex5/live/pc_tables.json`, 'utf8'));
const nameOf = (table, n) => tables.find((x) => x.table === table && x.addr[1] * 128 + x.addr[2] === n)?.name ?? null;
const width = (max) => Math.max(1, Math.ceil(Math.log2(max + 1)));


const J = JSON.stringify;
const out = { common: [], part: [] };
const odd = [];
// The map: the data list's rows (field order), each checked against the sweep: the bits the parameter changed must
// lie in the row's field. A row the data list calls reserve takes the sweep's placement when the unit stores it.
// Sweep artefacts are not used for placement: values the unit clamps (names, velocity 0, pitch bend, transpose) make
// 0 and 1 equal, and effect parameters unused by the baseline's reverb / chorus type do not change at all.
const dlRow = (key) => (key.startsWith('pc_') ? DL_COMMON : DL_PART).find((x) => x[0] === parseInt(key.slice(3), 16));
function changed(key) {
  const r = res[key];
  if (!r) return null;
  const bits = new Map();
  for (const diff of Object.values(r)) if (Array.isArray(diff)) for (const [i, a, b] of diff) if (i !== 'len') bits.set(i, (bits.get(i) ?? 0) | (a ^ b));
  return bits;
}
for (const [k, n, table, desc] of [
  ...Array.from({ length: 0x96 }, (_, n) => [`pc_${n.toString(16).padStart(2, '0')}`, n, 1, PERF_COMMON[n]]),
  ...Array.from({ length: 0x9b }, (_, n) => [`pp_${n.toString(16).padStart(2, '0')}`, n, 2, PERF_PART[n]]),
]) {
  const max = desc && desc[1] > 0 ? desc[1] : 127;
  const row = dlRow(k);
  let p = row ? { byte: row[1], shift: row[2], bits: row[3] } : null;
  if (!DATALIST) {
    const ch = changed(k);
    if (p && ch?.size) {
      const lo = p.byte, hi = p.bits > 8 ? p.byte + 1 : p.byte;
      const mask = p.bits > 8 ? 0xff : ((1 << p.bits) - 1) << p.shift;
      const outside = [...ch].filter(([i, m]) => i < lo || i > hi || (p.bits <= 8 && (m & ~mask)));
      // a voice change (TG bank / program) also loads the voice's control sets into the part (bytes 24-97)
      if (outside.length && !(table === 2 && (n === 0x04 || n === 0x1c))) odd.push(`${k} ${nameOf(table, n)}: outside the data list field: ${J(outside)}`);
    } else if (!p && ch?.size) {
      const [[i, m]] = [...ch].sort((a, b) => a[0] - b[0]);
      let shift = 0;
      while (shift < 7 && !((m >> shift) & 1)) shift++;
      p = { byte: i, shift, bits: Math.min(width(max), 8 - shift) };
      odd.push(`${k} ${nameOf(table, n)}: reserve in the data list, stored at byte ${i} bit ${shift} (${p.bits} bits)`);
    } else if (p && !ch?.size) odd.push(`${k} ${nameOf(table, n)}: no change in the sweep (data list placement kept)`);
  }
  (table === 1 ? out.common : out.part).push([n, nameOf(table, n), p ? p.byte : null, p ? p.shift : 0, p ? p.bits : 0]);
}
const SOURCE = DATALIST
  ? 'from the data list (Tables 8 / 9: field order, packed fields right-aligned as in the voice;\n// the bits checked against the 128 factory performances); to be confirmed by a sweep on the unit (re/ex5/live/perf_params.json)'
  : 'from the data list (Tables 8 / 9), confirmed by a parameter sweep of an EX5 in\n// Performance mode (re/ex5/live/sweep_perf.json, 2026-11-30); the data list reserve rows the unit stores placed as measured';
writeFileSync(`${ROOT}js/devices/defs/yamaha-ex-perf-map.js`, `// Generated by tools/yamaha/ex5_perf_gen.mjs ${SOURCE}. Do not edit.
// Rows: [Table 1 / Table 2 index (01 xx = 80h + xx), data list name,
// bulk byte (null: no change seen), shift, bits]. Common: the 132-byte common bulk; part: the 126-byte part bulk.
export const PERF_COMMON_MAP = ${J(out.common)};
export const PERF_PART_MAP = ${J(out.part)};
`);
console.log(odd.join('\n'));
