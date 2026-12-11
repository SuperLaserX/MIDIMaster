// Compare two MC-303 backups' sequencer files (mc303live.py backup): print each DT1 that differs or is new, by address,
// old and new data (hex). Queue row 56.
//   node tools/roland/mc303/seqdiff.mjs re/roland/mc303/backup/<old> re/roland/mc303/backup/<new> [seq_user_pattern ...]
import { readFileSync, existsSync } from 'node:fs';

const [a, b, ...names] = process.argv.slice(2);
const files = names.length ? names : ['seq_variation_setup', 'seq_rps_set', 'seq_pattern_set', 'seq_song_setup', 'seq_pattern_setup', 'seq_song', 'seq_user_pattern'];
const hex = (x) => Array.from(x, (v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
function msgs(path) {
  const out = new Map();
  if (!existsSync(path)) return out;
  const raw = readFileSync(path);
  for (let i = 0; i < raw.length;) {
    const j = raw.indexOf(0xf7, i);
    if (j < 0) break;
    const m = raw.subarray(i, j + 1);
    if (m[5] === 0x12) out.set(hex(m.subarray(6, 10)), m.subarray(10, m.length - 2));
    i = j + 1;
  }
  return out;
}
for (const f of files) {
  const A = msgs(`${a}/${f}.syx`), B = msgs(`${b}/${f}.syx`);
  const keys = [...new Set([...A.keys(), ...B.keys()])].sort();
  const diff = keys.filter((k) => hex(A.get(k) ?? []) !== hex(B.get(k) ?? []));
  console.log(`== ${f}: ${A.size} / ${B.size} messages, ${diff.length} differ`);
  for (const k of diff) console.log(`  ${k}\n    old ${A.has(k) ? hex(A.get(k)) : '(none)'}\n    new ${B.has(k) ? hex(B.get(k)) : '(none)'}`);
}
