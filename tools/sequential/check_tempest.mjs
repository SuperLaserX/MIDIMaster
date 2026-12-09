// Checks the Tempest sound editor (js/devices/defs/dsi-tempest.js) against its own Main OS 1.5.0.2, run in unicorn by
// tools/sequential/tempest_emu.py:
//   - export: random sounds (every parameter anywhere in its range, random names) go through the OS's "Export Sound
//     over MIDI" (0x9D040C74); the editor decodes each message back to the same sound (the export stamps Format
//     Version 3), and its own message for that sound equals the OS's in the 18 groups before the oddly padded last one;
//   - import: the editor's messages for random sounds go through the OS's import (0x9D031C20); the OS ends with the
//     same sound except where its import changes it on purpose (Glide Mode other than FixTime -> FixRate; Format
//     Version below 3: LFO Restart -> Note; below 2: Reverse off).
//
//   node tools/sequential/check_tempest.mjs [count]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as T from '../../js/devices/defs/dsi-tempest.js';
import { SOUND } from '../../js/devices/defs/dsi-tempest-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = path.join(ROOT, 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx');
const COUNT = Number(process.argv[2] || 60);

let seed = 0x7e5c;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (((t ^ (t >>> 14)) >>> 0) % (n + 1)); };
const MAX = new Map(SOUND.map(([p, , , , , max]) => [p, max]));
function randomSound(k) {
  const d = T.initSound();
  if (k === 0) return d;
  for (const [p] of SOUND) d[p] = rnd(MAX.get(p));
  // the sample number stays inside the 464 (bank 3 ends at index 79)
  for (const p of [14, 20]) { const s = rnd(463); d[p] = s & 0x7f; d[p + 1] = s >> 7; }
  for (let i = 0; i < 20; i++) d[T.SOUND_SIZE - 20 + i] = 32 + rnd(94);
  return d;
}
const sounds = Array.from({ length: COUNT }, (_, k) => randomSound(k));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-check-'));
const run = (mode, data) => {
  fs.writeFileSync(path.join(tmp, 'in.json'), JSON.stringify(data));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/tempest_emu.py'), SYX, mode, path.join(tmp, 'in.json'), path.join(tmp, 'out.json')]);
  return JSON.parse(fs.readFileSync(path.join(tmp, 'out.json'), 'utf8'));
};
const problems = [];
const diff = (a, b) => { const out = []; for (let p = 0; p < T.SOUND_SIZE; p++) if (a[p] !== b[p]) out.push(`${p}: ${a[p]} -> ${b[p]}`); return out; };

// ------------------------------------------------------------------ the OS exports, the editor reads
const exported = run('export', sounds.map((d) => Array.from(d)));
exported.forEach((msg, k) => {
  const want = Uint8Array.from(sounds[k]); want[124] = 3;
  if (!T.isSound(msg)) { problems.push(`export ${k}: not a sound message (${msg.length} bytes)`); return; }
  const d = diff(want, T.decodeSound(Uint8Array.from(msg)));
  if (d.length) problems.push(`export ${k}: the editor reads ${d.join(', ')}`);
  const mine = T.soundFrame(want);
  const at = mine.findIndex((b, i) => i < 4 + 8 * 18 && b !== msg[i]);
  if (at >= 0) problems.push(`export ${k}: the editor's message differs from the OS's at byte ${at}`);
});

// ------------------------------------------------------------------ the editor sends, the OS imports
const streams = sounds.map((d) => Array.from(T.unpackStream(T.soundFrame(d).slice(4, -1))));
const imported = run('import', streams);
imported.forEach((got, k) => {
  const want = Uint8Array.from(sounds[k]);
  if (want[25] !== 2) want[25] = 0;
  if (want[124] < 3) { want[125] = 1; want[126] = 1; }
  if (want[124] < 2) { want[121] = 0; want[122] = 0; }
  const d = diff(want, got);
  if (d.length) problems.push(`import ${k}: the OS loads ${d.join(', ')}`);
});
fs.rmSync(tmp, { recursive: true, force: true });

const glide = sounds.filter((d) => d[25] === 1 || d[25] === 3).length, old = sounds.filter((d) => d[124] < 3).length;
console.log(`${COUNT} sounds (${glide} with Glide Mode 1 or 3, ${old} with Format Version below 3): exported by the OS and read by the editor, sent by the editor and loaded by the OS`);
if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
console.log('all as expected');
