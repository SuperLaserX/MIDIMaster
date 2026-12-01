// Compare the 8-bit data of two EX5 bulk files (voice / performance: packed; VL: plain), print the bytes that differ.
//   node tools/yamaha/ex5_cmp.mjs A.syx B.syx
import { readFileSync } from 'node:fs';
import { parseExBulk, unpack7, VL_ID } from '../../js/devices/defs/yamaha-ex-sysex.js';

const data = (f) => { const b = parseExBulk(Array.from(readFileSync(f))); return { b, u: b.id === VL_ID ? b.raw : unpack7(b.raw) }; };
const [a, c] = process.argv.slice(2).map(data);
console.log(`A ${a.u.length} bytes (count ${a.b.count}, sum ${a.b.ok ? 'ok' : 'BAD'}), B ${c.u.length} bytes (count ${c.b.count}, sum ${c.b.ok ? 'ok' : 'BAD'})`);
const diff = [];
for (let i = 0; i < Math.max(a.u.length, c.u.length); i++) if (a.u[i] !== c.u[i]) diff.push(`${i}: ${a.u[i]} -> ${c.u[i]}`);
console.log(diff.length ? diff.join('\n') : 'identical');
