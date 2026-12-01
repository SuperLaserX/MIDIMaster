// The element layout of a VL / AN element from a parameter sweep (tools/yamaha/ex5live.py sweep): for each
// parameter number, the element byte it lands on and its bit field, from the bytes the values changed.
//   node tools/yamaha/ex5_engine_layout.mjs re/ex5/live/sweep_an_element.json [prefix]
// Prints `{ 0xNN: [byte, shift, bits], ... }` (16-bit fields: [first byte, 0, 16]) and what it could not place.
import { readFileSync } from 'node:fs';

const [file] = process.argv.slice(2);
const res = JSON.parse(readFileSync(file, 'utf8'));
const COMMON = 236;
const out = [];
const odd = [];
for (const [key, byValue] of Object.entries(res)) {
  const n = parseInt(key.split('_')[1], 16);
  const bytes = new Map(); // element byte -> mask of bits that changed
  for (const diff of Object.values(byValue)) {
    if (typeof diff === 'string') continue;
    for (const [i, a, b] of diff) if (i >= COMMON && i < COMMON + 132) bytes.set(i - COMMON, (bytes.get(i - COMMON) ?? 0) | (a ^ b));
  }
  // a wave or bank change also reloads other bytes: keep the lowest changed byte (and its neighbour for 16 bits)
  const list = [...bytes.keys()].sort((a, b) => a - b);
  if (!list.length) { odd.push(`${key}: no change`); continue; }
  if (list.length > 2 || (list.length === 2 && list[1] !== list[0] + 1)) odd.push(`${key}: bytes ${list.join(',')}`);
  if (list.length >= 2 && list[1] === list[0] + 1 && bytes.get(list[0]) <= 3) { out.push([n, list[0], 0, 16]); continue; }
  const m = bytes.get(list[0]);
  let shift = 0;
  while (!((m >> shift) & 1)) shift++;
  let top = 7;
  while (!((m >> top) & 1)) top--;
  out.push([n, list[0], shift, top - shift + 1]);
}
const hex = (n) => `0x${n.toString(16).padStart(2, '0')}`;
console.log(`{\n${out.map(([n, o, s, b]) => `  ${hex(n)}: [${o}, ${s}, ${b}],`).join('\n')}\n}`);
if (odd.length) console.log('check by hand:\n  ' + odd.join('\n  '));
