// Check the editor's binary <-> SysEx conversion (roland-tr-8s-mem.js) against two backups of the same unit state:
// the RQ1 replies (tr8s_backup.py: sys.syx, kits.syx, patterns.syx) and the binary blocks (tr8s_blk.py backup:
// system.bin, kits.bin, patterns.bin). Every field of every kit / pattern / the system must match both ways.
//
// usage: node tools/roland/tr8s/check_bin.mjs SYX_DIR PATTERN_SYX_DIR BIN_DIR

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { KIT, PTN, SYS, applyDt1, locate, fromBinary, toBinary, areaDefaults } from '../../../js/devices/defs/roland-tr-8s-mem.js';

const [syxDir, ptnDir, binDir] = process.argv.slice(2);
const msgs = (file) => {
  const b = readFileSync(file);
  const out = [];
  let i = 0;
  while (i < b.length) { const j = b.indexOf(0xf7, i); out.push(b.subarray(i, j + 1)); i = j + 1; }
  return out;
};

function check(area, syxFile, binFile, count) {
  if (!existsSync(syxFile) || !existsSync(binFile)) { console.log(area.key, 'missing files'); return; }
  const items = Array.from({ length: count }, () => areaDefaults(area));
  const seen = Array.from({ length: count }, () => 0);
  for (const m of msgs(syxFile)) { const l = locate(m); if (l?.area === area) seen[l.n] += applyDt1(items[l.n], area, m); }
  const bin = readFileSync(binFile);
  let bad = 0;
  let same = 0;
  for (let n = 0; n < count; n++) {
    const block = bin.subarray(n * area.bin, (n + 1) * area.bin);
    const d = fromBinary(area, block);
    const diffs = [];
    for (const s of area.segments) for (let i = s.offset; i < s.offset + s.size; i++) if (d[i] !== items[n][i]) diffs.push(i);
    // back to binary: equal except where the unit's block holds an out-of-range value that RQ1 answers as a default
    const back = toBinary(area, items[n], block);
    const again = fromBinary(area, back);
    const bdiff = again.findIndex((x, i) => x !== d[i]);
    // padding bytes keep `like`; a fresh block must equal the unit's except padding
    const fresh = toBinary(area, items[n]);
    const pad = fresh.reduce((t, x, i) => t + (x !== block[i] ? 1 : 0), 0);
    if (diffs.length || bdiff >= 0) { bad++; if (bad < 4) console.log(area.key, n, 'binary read differs from RQ1 at', diffs.slice(0, 8), 'binary written back differs at', bdiff); } else same++;
    if (n === 0) console.log(area.key, 'bytes from RQ1:', seen[0], 'padding bytes not zero in the unit\'s block:', pad);
  }
  console.log(area.key, `${same} equal, ${bad} different`);
}

check(SYS, join(syxDir, 'sys.syx'), join(binDir, 'system.bin'), 1);
check(KIT, join(syxDir, 'kits.syx'), join(binDir, 'kits.bin'), 128);
check(PTN, join(ptnDir, 'patterns.syx'), join(binDir, 'patterns.bin'), 128);
