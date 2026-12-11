// Which sound-module part setting each byte of a pattern's part setup becomes (queue row 56). Reads the probe files
// written by mc303seq.py load (a variation read, then the 48 bulk) and the data ROM's PTIF record of the variation's
// base preset; prints, for each pattern part, the PTIF part bytes next to the loaded part's parameters.
//   node tools/roland/mc303/seqmap.mjs re/roland/mc303/fw/data10.bin re/roland/mc303/probe/s4/var_*.json
import { readFileSync } from 'node:fs';
import * as SM from '../../../js/devices/defs/roland-mc303-sm.js';

const [rom, ...files] = process.argv.slice(2);
const data = readFileSync(rom);
const PTIF = 0xa062;
const hex = (v) => v.toString(16).toUpperCase().padStart(2, '0');
// candidate block addresses (40 1x yy / 40 2x yy) of the sound module part
const ADDRS = [0x00, 0x01, 0x02, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23,
  0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x39, ...Array.from({ length: 0x5b }, (_, i) => 128 + i)];
const name = (a) => (a >= 128 ? `2x ${hex(a - 128)}` : `1x ${hex(a)}`);
const votes = {}; // ptif byte -> address -> agree count
for (const f of files) {
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const nib = j.reply[0][1].split(' ').map((x) => parseInt(x, 16));
  const base = (nib[1] << 12) | (nib[2] << 8) | (nib[3] << 4) | nib[4];
  const rec = data.subarray(PTIF + base * 184, PTIF + base * 184 + 184);
  console.log(`== ${f}: variation ${j.request[0]} base ${base}; header ${Array.from(rec.subarray(0, 24), hex).join(' ')}`);
  SM.PATTERN_BLOCKS.forEach((b, p) => {
    const part = SM.partFromBulk(Uint8Array.from(j.blocks[SM.bulkIndexOf(b)]));
    const pr = rec.subarray(24 + p * 20, 44 + p * 20);
    console.log(`  part ${p ? p : 'R'} ptif ${Array.from(pr, hex).join(' ')} | tone ${hex(part[0])} ${hex(part[1])} lvl ${hex(part[0x19])} pan ${hex(part[0x1c])} rev ${hex(part[0x22])} cho ${hex(part[0x21])} ks ${hex(part[0x16])} mod ${Array.from(part.subarray(0x30, 0x38), hex).join(' ')} lfo ${part[0x39]} bend ${hex(part[128 + 0x10])} modctl ${Array.from(part.subarray(128, 139), hex).join(' ')}`);
    for (let k = 0; k < 20; k++) for (const a of ADDRS) {
      votes[k] ??= {};
      votes[k][a] ??= [0, 0];
      votes[k][a][1]++;
      if (part[a] === pr[k]) votes[k][a][0]++;
    }
  });
}
console.log('\nPTIF part byte -> sound module addresses that always equal it:');
for (let k = 0; k < 20; k++) {
  const all = Object.entries(votes[k]).filter(([, [ok, n]]) => ok === n).map(([a]) => name(Number(a)));
  console.log(`  ${String(k).padStart(2)}: ${all.join(', ') || '-'}`);
}
