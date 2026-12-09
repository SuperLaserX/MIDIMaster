// Holds the Prophet-6 editor (js/devices/defs/dsi-prophet6.js) to its own Main OS 1.7.5, run in unicorn by
// tools/sequential/p6_emu.py:
//   - load:  random programs of every format (parameter 105 = 0..7) loaded by the OS's program load 0x9D076050 (the
//            format upgrades) against the editor's upgradeProgram;
//   - clamp: random programs with values past their maxima through 0x9D080CB4 (what a received program goes
//            through) against the editor's clampProgram;
//   - the 500 factory programs (re/sequential/prophet6/sounds/P6_Programs_v1.01.syx, formats 1-5), when present,
//            both ways.
//
//   node tools/sequential/check_p6.mjs [P6_Main_1.7.5.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { upgradeProgram, clampProgram, PARAM_COUNT, PROGRAM_SIZE, _test } from '../../js/devices/defs/dsi-prophet6.js';
import { unpackMS } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet6/fw/P6_Main_1.7.5.syx');
const FACTORY = path.join(ROOT, 're/sequential/prophet6/sounds/P6_Programs_v1.01.syx');
const { RANGE } = _test;

let seed = 6;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function randomProgram(version, over) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PARAM_COUNT; p++) { const r = RANGE.get(p) || { max: 0 }; d[p] = over && rnd(4) === 0 ? rnd(256) : rnd(r.max + 1); }
  if (version != null) d[105] = version;
  return d;
}
function runOs(mode, programs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p6c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(programs.map((d) => Array.from(d))));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p6_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')]);
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
function compare(what, programs, mode, mine) {
  const theirs = runOs(mode, programs);
  let bad = 0;
  programs.forEach((d, i) => {
    const m = mine(Uint8Array.from(d));
    const diff = [];
    for (let p = 0; p < PARAM_COUNT; p++) if (m[p] !== (theirs[i][p] & 0xff)) diff.push(`${p}: OS ${theirs[i][p]}, editor ${m[p]}`);
    if (diff.length) { bad++; if (bad <= 5) console.log(`${what} #${i} (format ${d[105]}):`, diff.slice(0, 8).join('; ')); }
  });
  console.log(`${what}: ${programs.length - bad}/${programs.length} as the OS`);
  return bad;
}

let bad = 0;
const loads = [];
for (let v = 0; v <= 7; v++) for (let i = 0; i < 25; i++) loads.push(randomProgram(v, false));
bad += compare('load (format upgrades)', loads, 'load', upgradeProgram);
const clamps = Array.from({ length: 60 }, () => randomProgram(null, true));
bad += compare('clamp (a received program)', clamps, 'clamp', clampProgram);
if (fs.existsSync(FACTORY)) {
  const b = fs.readFileSync(FACTORY);
  const factory = [];
  for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); factory.push(unpackMS(Array.from(b.subarray(i + 6, j)), PROGRAM_SIZE)); i = j + 1; }
  bad += compare('factory programs loaded', factory, 'load', upgradeProgram);
  bad += compare('factory programs received', factory, 'clamp', clampProgram);
}
console.log(bad ? `${bad} differ` : 'all as the OS');
process.exitCode = bad ? 1 : 0;
