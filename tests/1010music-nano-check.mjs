// For the emulator tests of the nanobox editors (1010music-lemondrop, -fireball, -razzmatazz, -tangerine): presets and settings files that hold every value
// of every setting, and the comparison with what the unit's own loader and writer make of them (tools/1010music/check_nanobox.py).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const TOOL = 'tools/1010music/check_nanobox.py';
export const ready = (image) => existsSync(image) && existsSync(TOOL);
/** The values to send of a setting: every entry of a list, a number's limits and seven between. */
export function valuesOf(P, type, name) { const s = P.shape(type, name); return s.options ? s.options.map(([v]) => v) : [0, 8, 1, 2, 3, 4, 5, 6, 7].map((i) => s.min + Math.floor((s.max - s.min) * i / 8)); }
/** A preset with the values of run `run`: the longest lists need `runs(P)` of them. more(d, run): what only this unit has. */
export function fill(F, P, run, sources) {
  const d = F.newPreset('Run'); let k = run;
  for (const s of F.slots) {
    if (s.types.length > 1) F.setType(d, s, s.types[run % s.types.length]);
    const type = F.typeOf(d, s); if (s.file) F.setFile(d, s, run % 5 ? `Samples\\Sound ${run} ${s.i} & <x>.wav` : '');
    for (const [name] of F.M.cells[type]) { if (name === 'wavesel') continue; const l = valuesOf(P, type, name); F.put(d, s, name, l[(run + s.synth) % l.length]); }
    const dests = P.destsFor(d, s), list = sources[s.fx ? 'fx' : 'cell'];
    for (let m = 0; m < 12 && dests.length && list; m++, k++) { const dest = dests[(run * 4 + m % 4) % dests.length], slot = Math.floor(m / 4), src = list[k % list.length][0]; if (F.findMod(d, s, dest, slot) >= 0 || (dest === 'macpitchmod' && slot > 1)) continue; if (F.has(s, 'lfobeatsync') && F.mods(d, s).length > 5) break; F.writeMod(d, s, m, { src, dest, slot, chan: src === 'midicc' ? k % 16 : 0, cc: src === 'midicc' ? k % 120 : 0, amount: [-1000, 1000, 0, 1, -333][k % 5] }); }
    if (s.steps) for (let i = 0; i < 32; i++) if ((i + run) % 3) F.setStep(d, s, i, [-1000, 1000, 0, 83, -500][(i + run) % 5]);
  }
  return d;
}
/** expect(text): what the unit is known to write for a preset of ours, when that is not the same text. raw: more preset files, not
 *  written by the editor: opened and saved by the unit and by the editor, with the same result. */
export function check({ F, P, unit, image, presets, work, expect = (t) => t, raw = [] }) {
  rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  const files = {}; presets.forEach((d, i) => { files[`p${String(i).padStart(3, '0')}`] = F.writePreset(d); });
  const ours = { ...files }; raw.forEach((b, i) => { const n = `pr${String(i).padStart(3, '0')}`; files[n] = b; ours[n] = F.writePreset(F.readPreset(b)); });
  const set = F.M.cells.settings.map(([n]) => [n, valuesOf(P, 'settings', n)]);
  for (let r = 0; r < Math.max(...set.map(([, l]) => l.length)); r++) { const d = F.newSettings(); for (const [n, l] of set) F.putSetting(d, n, l[r % l.length]); files[`s${String(r).padStart(3, '0')}`] = ours[`s${String(r).padStart(3, '0')}`] = F.writeSettings(d); }
  for (const [n, b] of Object.entries(files)) writeFileSync(`${work}/${n}.xml`, b);
  const texts = [], done = new Set(); for (const l of Object.values(F.M.cells)) for (const [, , kind, , lo, hi] of l) if ([7, 8, 9, 10, 12].includes(kind) && hi !== undefined && !done.has(`${kind}/${lo}/${hi}`)) { done.add(`${kind}/${lo}/${hi}`); for (let i = 0; i <= 40; i++) texts.push([kind, lo + Math.floor((hi - lo) * i / 40)]); for (const v of [1, -1, 49, 99, 101, -99, 999, -12345]) if (v >= lo && v <= hi) texts.push([kind, v]); }
  writeFileSync(`${work}/texts.json`, JSON.stringify(texts));
  const r = spawnSync('python', [TOOL, unit, image, work], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }); assert.equal(r.status, 0, r.stderr.slice(-900));
  const bad = [];
  for (const [n, b] of Object.entries(ours)) { const a = expect(Buffer.from(b).toString()).split('\n'), u = readFileSync(`${work}/${n}.out`).toString().split('\n'); if (a.join('\n') !== u.join('\n')) { const i = a.findIndex((x, k) => x !== u[k]); bad.push(`${n} line ${i}: ${a[i]?.trim().slice(0, 420)} | ${u[i]?.trim().slice(0, 420)}`); } }
  assert.deepEqual(bad.slice(0, 6), [], `${bad.length} of ${Object.keys(files).length}`);
  const said = JSON.parse(readFileSync(`${work}/texts.out`, 'utf8')), off = texts.map(([k, v], i) => [k, v, P.show(k, v), said[i]]).filter((x) => x[2] !== x[3]);
  assert.deepEqual(off.slice(0, 12), []);
  return { files: Object.keys(files).length, texts: texts.length };
}
