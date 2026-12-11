// For each probe file (mc303seq.py load), find the data ROM pattern record (PTIF, 184 bytes: a 24-byte header, then
// 8 parts of 20 bytes) whose part tones (bytes 18-19) best match the tones the read loaded into the sound module, and
// print the part order that matches. Queue row 56.
//   node tools/roland/mc303/seqfind.mjs re/roland/mc303/fw/data10.bin re/roland/mc303/probe/s4/var_*.json
import { readFileSync } from 'node:fs';
import * as SM from '../../../js/devices/defs/roland-mc303-sm.js';

const [rom, ...files] = process.argv.slice(2);
const data = readFileSync(rom);
const PTIF = 0xa062;
const hex = (v) => v.toString(16).toUpperCase().padStart(2, '0');
for (const f of files) {
  const j = JSON.parse(readFileSync(f, 'utf8'));
  const nib = j.reply[0][1].split(' ').map((x) => parseInt(x, 16));
  const base = (nib[1] << 12) | (nib[2] << 8) | (nib[3] << 4) | nib[4];
  const sm = SM.PATTERN_BLOCKS.map((b) => SM.partFromBulk(Uint8Array.from(j.blocks[SM.bulkIndexOf(b)])));
  let best = null;
  for (let r = 0; r < 133; r++) {
    const rec = data.subarray(PTIF + r * 184, PTIF + r * 184 + 184);
    // part order guess: PTIF parts 0..7 -> SM parts (try every rotation)
    for (let rot = 0; rot < 8; rot++) {
      let score = 0;
      for (let p = 0; p < 8; p++) {
        const pr = rec.subarray(24 + p * 20, 44 + p * 20);
        const s = sm[(p + rot) % 8];
        if (pr[18] === s[0] && pr[19] === s[1]) score += 2;
        if (pr[15] === s[0x22]) score++;
        if (pr[16] === s[0x21]) score++;
      }
      if (!best || score > best.score) best = { r, rot, score };
    }
  }
  console.log(`${f.split(/[\\/]/).pop()} base ${base}: best record ${best.r} rotation ${best.rot} score ${best.score}/32`);
}
