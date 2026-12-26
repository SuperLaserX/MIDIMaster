// The SPD-SX editor's files against the unit's own reader and writer (OS 1.10 in tools/roland/td/spdsx_unit.py): byte for byte, with its limits and its order of
// the waves. Skipped without the firmware image or Python's unicorn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { _test, demoFiles } from '../js/devices/defs/roland-spdsx.js';
import * as F from '../js/devices/defs/roland-spdsx-files.js';
import * as D from '../js/devices/defs/roland-spdsx-data.js';

const TOOL = process.env.SPDSX_UNIT ?? fileURLToPath(new URL('../tools/roland/td/spdsx_unit.py', import.meta.url)), IMAGE = TOOL.replace(/tools[\\/].*$/, 're/roland/td/img/spdsx.bin');
const has = existsSync(TOOL) && existsSync(IMAGE) && spawnSync('python', ['-c', 'import unicorn']).status === 0, skip = has ? false : 'no SPD-SX firmware or no unicorn here';
function unit(files, run) { const r = spawnSync('python', [TOOL, 'check'], { input: JSON.stringify({ files, run }), encoding: 'utf8', maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr.slice(-500)); return JSON.parse(r.stdout); }

test('its first kit is the editor\'s', { skip }, () => {
  const t = unit({}, [['first', 0]])[F.kitFile(0)]; assert.equal(F.writeKit(F.makeKit()), t); assert.equal(F.writeKit(F.readKit(t)), t);
});

test('it reads the editor\'s kits and writes them the same, every effect type', { skip }, () => {
  const files = {}, run = [];
  for (let k = 0; k < 21; k++) {
    const d = _test.demoKit(k % 3); F.setFxType(d, F.FX.fx1, k); F.setFxType(d, F.FX.fx2, 20 - k); F.setKitName(d, `Type ${k}`);
    for (let i = 0; i < 20; i++) F.put(d, F.FX.fx1.prm(i), F.fxRow(k, i)[1]); // the highest values
    F.PLACES.forEach((_, p) => D.PAD.forEach(([, lo, hi], i) => F.put(d, F.padAt(p) + i, (k + p + i) % 2 ? lo : hi)));
    files[F.kitFile(k)] = F.writeKit(d); run.push(['kit', k]);
  }
  assert.deepEqual(unit(files, run), files);
});

test('values out of range: its limits are the editor\'s', { skip }, () => {
  const files = {}, run = [];
  [99999, -99999].forEach((v, s) => [3, 11].forEach((type, j) => { const k = 2 * s + j; files[F.kitFile(k)] = F.writeKit(F.makeKit()).replace(/>-?\d+</g, `>${v}<`).replace(/<(Fx[12]Type)>-?\d+</g, `<$1>${type}<`); run.push(['kit', k]); }));
  const bad = F.writeSystem(F.makeSystem()).replace(/>-?\d+</g, '>99999<').replace(/<FxType>\d+</, '<FxType>1<'); files[F.SYSTEM_FILE] = bad; run.push(['system', 0]);
  const got = unit(files, run);
  for (const [p, t] of Object.entries(files)) assert.equal(got[p], p === F.SYSTEM_FILE ? F.writeSystem(F.readSystem(t)) : F.writeKit(F.readKit(t)), p);
});

test('it reads the editor\'s setup and writes it the same', { skip }, () => {
  const s = F.makeSystem(); D.SYS.forEach(([, , hi], i) => F.put(s, F.systemAt('SysPrm', 'ClickSndGrp') + i, hi)); for (let n = 0; n < 8; n++) { F.setChainName(s, n, `Chain ${n}`); F.put(s, F.systemAt('KitChain', 'Stp3', n), 10 * n); }
  F.setFxType(s, F.FX.master, 19); const files = { [F.SYSTEM_FILE]: F.writeSystem(s) }; assert.deepEqual(unit(files, [['system', 0]]), files);
});

test('waves: its files and the order of its list', { skip }, () => {
  const all = Object.fromEntries(Object.entries(demoFiles()).map(([p, b]) => [p.replace('Roland/SPD-SX/', ''), b])), names = ['Zz', 'kick', 'Kick', 'Kick', '', '~', 'Demo Kick', 'Kick 2'], files = {}, run = [['list', 0]], waves = new Map(); let list = [];
  for (const [p, b] of Object.entries(all)) if (p.startsWith('WAVE/PRM')) files[p] = F.decode(b);
  for (let n = 0; n < 12; n++) { waves.set(n, F.readWave(files[F.waveFile(n)])); run.push(['add', n]); }
  names.forEach((name, i) => { const n = 98 + i, w = { ...F.newWave(name, n), tag: i, tempo: 900 + i }; waves.set(n, w); files[F.waveFile(n)] = F.writeWave(w); run.push(['add', n]); });
  for (const n of waves.keys()) list = F.addToList(list, n, (x) => waves.get(x).name);
  const got = unit(files, [...run, ['savelist', 0], ...[0, 99, 105].map((n) => ['wave', n])]);
  assert.equal(got[F.LIST_FILE], F.writeList(list)); for (const [p, t] of Object.entries(files)) assert.equal(got[p], t, p);
});

test('its own receiver answers a whole identity request as the editor expects, and no other SysEx', { skip }, () => {
  const rq = (model) => [0xf0, 0x41, 0x10, ...model, 0x11, 0, 0, 0, 0, 0, 0, 0, 16, 0x70, 0xf7], id = (dev, ...rest) => [0xf0, 0x7e, dev, ...rest, 0xf7];
  const r = spawnSync('python', [TOOL, 'sysex'], { input: JSON.stringify([id(0x7f, 6, 1), id(0x10, 6, 1), id(0x11, 6, 1), id(0x7f, 6, 2), rq([0, 0, 0x5b]), rq([0, 0x5b]), id(0x7f, 6, 1)]), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr.slice(-500));
  const got = JSON.parse(r.stdout); assert.deepEqual(got.map((x) => x.length), [1, 1, 0, 0, 0, 0, 1]); assert.deepEqual(got[0][0].slice(0, 8), [0xf0, 0x7e, 0x10, 6, 2, 0x41, ...def.identity.family]); assert.equal(got[0][0].at(-1), 0xf7);
});
