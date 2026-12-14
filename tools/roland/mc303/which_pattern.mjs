// Row 56g: which MC-303 pattern a set of part settings comes from (remote_probe.py parts / current / read --json): each
// preset A-01..C-33 (its setup from the data ROM, re/roland/mc303/fw/data10.bin) and each user pattern U-01..U-50 (its
// pattern setup from a backup) compared part by part: tone, level, pan, sends, cutoff and resonance (clamped to 0E-72 as
// the MC-303 loads them).
//   node tools/roland/mc303/which_pattern.mjs <probe.json> [re/roland/mc303/backup/<name>] [--key current|loaded|before]
import { readFileSync, existsSync } from 'node:fs';
import { openDataRom, presetRecord } from '../../../js/devices/defs/roland-mc303-rom.js';
import { PRESETS, presetLabel } from '../../../js/devices/defs/roland-mc303-lists.js';
import * as SQ from '../../../js/devices/defs/roland-mc303-seq.js';

const args = process.argv.slice(2);
const kIdx = args.indexOf('--key');
const key = kIdx >= 0 ? args.splice(kIdx, 2)[1] : null;
const [file, backup = 're/roland/mc303/backup/2026-12-14_56g_start'] = args;
const probe = JSON.parse(readFileSync(file, 'utf8'));
const rows = Array.isArray(probe) ? probe : probe[key ?? 'current'];
const clamp = (v) => Math.max(0x0e, Math.min(0x72, v));
// a part's 20 setup bytes -> what the sound module holds after the load (row 56a)
const fromSetup = (s) => ({ tone: [s[18], s[19]], level: s[11], pan: s[12], reverb: s[15], chorus: s[16], cutoff: clamp(s[4]), resonance: clamp(s[5]) });
const FIELDS = ['tone', 'level', 'pan', 'reverb', 'chorus', 'cutoff', 'resonance'];
const same = (a, b, f) => JSON.stringify(a[f]) === JSON.stringify(b[f]);
function score(parts) {
  let n = 0;
  rows.forEach((r, p) => { for (const f of FIELDS) if (same(r, parts[p], f)) n++; });
  return n;
}
const cands = [];
const romPath = 're/roland/mc303/fw/data10.bin';
if (existsSync(romPath)) {
  const rom = openDataRom(readFileSync(romPath));
  const pats = PRESETS.filter((p) => p.kind === 'pattern');
  pats.forEach((p, n) => {
    const s = presetRecord(rom, n).setup.subarray(24);
    cands.push({ name: presetLabel(p), parts: Array.from({ length: 8 }, (_, k) => fromSetup(s.subarray(k * 20, k * 20 + 20))) });
  });
}
const psu = `${backup}/seq_pattern_setup.syx`;
if (existsSync(psu)) {
  const raw = readFileSync(psu);
  const msgs = [];
  for (let i = 0; i < raw.length;) { const j = raw.indexOf(0xf7, i); if (j < 0) break; msgs.push(Uint8Array.from(raw.subarray(i, j + 1))); i = j + 1; }
  const t = SQ.tableFromMsgs(SQ.PSU.aa, msgs, SQ.patternSetupsInit());
  for (let n = 0; n < SQ.PSU.count; n++) {
    const o = n * SQ.PSU.size + SQ.PSU.header;
    cands.push({ name: `U-${String(n + 1).padStart(2, '0')}`, parts: Array.from({ length: 8 }, (_, k) => fromSetup(t.subarray(o + k * 20, o + k * 20 + 20))) });
  }
}
const max = rows.length * FIELDS.length;
const ranked = cands.map((c) => ({ ...c, score: score(c.parts) })).sort((a, b) => b.score - a.score);
console.log(`${file}${key ? ` (${key})` : ''}: best matches of ${cands.length} patterns (fields equal of ${max})`);
for (const c of ranked.slice(0, 6)) console.log(`  ${String(c.score).padStart(3)}  ${c.name}`);
