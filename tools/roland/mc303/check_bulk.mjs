// Check the editor's reading of the 48 bulk against the unit's individual answers (mc303probe.py output):
//   node tools/roland/mc303/check_bulk.mjs re/roland/mc303/probe/bulk48_a.json 9 re/roland/mc303/probe/scan_4019.json re/roland/mc303/probe/scan_4029.json
// Prints every address whose individual answer differs from the value decoded from the bulk (none: the layout holds).
import { readFileSync } from 'node:fs';
import * as SM from '../../../js/devices/defs/roland-mc303-sm.js';

const [bulkFile, blockArg, ...scans] = process.argv.slice(2);
const block = parseInt(blockArg, 16);
const bulk = JSON.parse(readFileSync(bulkFile, 'utf8'));
const d = SM.partFromBulk(Uint8Array.from(bulk.blocks[SM.bulkIndexOf(block)]));
let checked = 0, bad = 0;
for (const f of scans) {
  const scan = JSON.parse(readFileSync(f, 'utf8'));
  for (const [addr, replies] of Object.entries(scan)) {
    if (!replies.length) continue;
    const [, , bb, cc] = addr.split(' ').map((x) => parseInt(x, 16));
    if ((bb & 15) !== block) continue;
    const base = (bb & 0xf0) === 0x20 ? 128 : 0;
    if (!base && cc >= 0x41 && cc <= 0x4b) continue; // the unit answers 12 bytes from any scale tuning address
    if (!base && cc === 0x50) continue; // 40 1x 50: 12 bytes the manual does not list (not in the bulk)
    const vals = replies[0][1].split(' ').map((x) => parseInt(x, 16));
    vals.forEach((v, i) => {
      checked++;
      if (d[base + cc + i] !== v) { bad++; console.log(`${addr} +${i}: unit ${v.toString(16)} bulk ${d[base + cc + i].toString(16)}`); }
    });
  }
}
console.log(`${checked} values checked, ${bad} differ`);
