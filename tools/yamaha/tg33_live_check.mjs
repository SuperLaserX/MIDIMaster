// Live check of the TG33 editor's parameter changes and the TG33's side effects (AM switch, MAX bits, FM delay pair,
// EG presets, FM wave defaults): the editor's messages go to the unit, its voice is read back and compared with the
// editor's own copy; then the backup voice goes back into the edit buffer and is read back equal.
//
//   node tools/yamaha/tg33_live_check.mjs "MIDI (OCTA-CAPTURE)"
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VOICE, paramChange } from '../../js/devices/defs/yamaha-tg33.js';
import * as B from '../../js/devices/defs/yamaha-tg33-bulk.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const port = process.argv[2] || 'MIDI (OCTA-CAPTURE)';
const backupFile = `${ROOT}re/tg33/backup/tg33_VE_2026-12-07.syx`;
const backup = B.decode(Array.from(readFileSync(backupFile))).voice;
const find = (label, offset) => VOICE.find((p) => p.label === label && p.offset === offset);
const changes = [
  [find('AM', 0x20), 5],
  [find('IL', 0x2a), 0],
  [find('Delay', 0x4a), 1],
  [find('EG Type', 0x5c), 7],
  [find('Wave', 0x6a), 10],
];
const want = Uint8Array.from(backup);
const hexes = changes.map(([p, v]) => {
  writeParam(want, p, v);
  p.after?.(want, readParam(want, p), {});
  return paramChange(p, v, { deviceId: 0 }).map((x) => x.toString(16).padStart(2, '0')).join(' ');
});
const out = `${ROOT}re/tg33/live/stage2_effects.json`;
execFileSync('python', ['-I', `${ROOT}tools/yamaha/tg33_live.py`, port, out, ...hexes.map((h) => `send:${h}`), 'req:VE', `file:${backupFile}`, 'req:VE'], { stdio: 'inherit' });
const r = JSON.parse(readFileSync(out, 'utf8')).filter((x) => x.step === 'req:VE');
const got = B.decode(r[0].replies[0].split(' ').map((h) => parseInt(h, 16))).voice;
const back = B.decode(r[1].replies[0].split(' ').map((h) => parseInt(h, 16))).voice;
const diff = Array.from(got).map((x, i) => (x !== want[i] ? `${i.toString(16)}: unit ${x.toString(16)} editor ${want[i].toString(16)}` : null)).filter(Boolean);
const changed = Array.from(got).map((x, i) => (x !== backup[i] ? i.toString(16) : null)).filter(Boolean);
const restored = Array.from(back).every((x, i) => x === backup[i]);
writeFileSync(`${ROOT}re/tg33/live/stage2_effects_result.json`, JSON.stringify({ changed, diff, restored }, null, 1));
console.log('bytes the unit changed:', changed.join(' '));
console.log(diff.length ? `editor differs from the unit: ${diff.join('; ')}` : 'the editor\'s copy equals the unit\'s voice byte for byte');
console.log('backup restored:', restored);
