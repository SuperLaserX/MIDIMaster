// The Quantum / Iridium editors against OS 4.0.6 itself, its routines run in an emulator (tools/waldorf/quantum_check.py): how the unit
// loads files of every version, what it writes, what it shows, and its MIDI-CI session. Made-up patches only. Skips without the unpacked OS
// (re/waldorf/quantum, not in the repository) or the emulator.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as F from '../js/devices/defs/waldorf-quantum-file.js';
import * as CI from '../js/devices/defs/korg-opsix-ci.js';
import { shown } from '../js/devices/defs/waldorf-quantum-texts.js';
import { depOf } from '../js/devices/defs/waldorf-quantum-params.js';
import { simulate } from '../js/devices/defs/waldorf-quantum-sim.js';
import { step } from './helpers/random.js';

const [OS, PY] = ['re/waldorf/quantum/q406.bin', 'tools/waldorf/quantum_check.py'];
const there = fs.existsSync(OS) && fs.existsSync(PY) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: there ? false : 'no OS image or emulator' };
const b64 = (b) => Buffer.from(b).toString('base64');
const un64 = (t) => new Uint8Array(Buffer.from(t, 'base64'));
let seed = 7;
const rnd = () => (seed = step(seed)) / 2147483648;
const T = F.tableOf('quantum');

/** A made-up patch file of a version: random values, some settings missing. */
function madeUp(ver, flag, without = null) {
  const slots = T.filter((p) => p.scope <= 2 && p.key !== without && rnd() > 0.1).map((p) => [p.key, p.kind === 't' ? 0 : p.kind === 'l' ? Math.floor(rnd() * (F.placesOf(p, 'quantum') || p.list).length) : rnd(), p]);
  if (ver < 8) for (let n = 1; n <= 5; n++) slots.push([`FX${n}DryWet`, rnd()], [`FX${n}Control`, rnd()]);
  const b = new Uint8Array(0x200 + 68 * slots.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, F.MAGIC, true); v.setUint32(4, ver, true); v.setUint16(0xe8, slots.length, true); b[0x1b4] = flag;
  slots.forEach(([key, x, p], i) => {
    const o = 0x200 + 68 * i;
    v.setFloat32(o, x, true); b.set(F.bytesOf(key, 32), o + 4);
    if (p?.kind === 'l') b.set(F.bytesOf(p.list[F.placesOf(p, 'quantum')?.[x] ?? x], 32), o + 36);
    if (p?.kind === 't') b.set(/Macro|Template/.test(key) ? F.bytesOf('Text', 32) : p.bytes, o + 36);
  });
  return b;
}
const files = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].flatMap((v) => [0, 1].map((flag) => madeUp(v, flag))).concat([9, 11, 12].map((v) => madeUp(v, 1, 'FilterDomain')));
const patches = [F.initPatch('quantum'), F.decode(files[23]), F.decode(files[4])];
const hex = (b) => Buffer.from(b).toString('hex');
const valuesOf = (d) => Object.fromEntries(T.map((p) => {
  if (p.scope > 3) return [p.key, p.kind === 't' ? hex(p.bytes) : F.defaultOf(p, 'quantum')];
  if (p.kind === 't') return [p.key, hex(F.getBytes(d, 0, p.key))];
  const x = F.getF(d, 0, p.key); const at = F.placesOf(p, 'quantum');
  return [p.key, at ? at.indexOf(Math.trunc(x + 1e-4)) : x];
}));
// one setting for each way to write a value
const DEPS = ['FilterDomain', 'DigiFormerType', 'DigiFormerColor', 'EqFreqShift', 'EqMasterGain', ...[1, 2, 3].flatMap((n) => [`Osc${n}WavetableFXType`, ...[1, 2, 3, 4, 5, 6].map((k) => `V4Osc${n}Kernel${k}PitchMode`)])];
const kinds = new Map(T.filter((p) => p.kind === 'f' && p.scope <= 3).map((p) => [p.text, p]));
const asked = [];
for (const [d, n] of [[patches[0], 41], [patches[1], 11], [patches[2], 11]]) {
  const deps = Object.fromEntries(DEPS.filter((k) => F.byKey.has(k)).map((k) => [k, F.getF(d, 0, k)]));
  for (const [text, p] of kinds) for (let i = 0; i < n; i++) asked.push({ text, p, x: Math.fround(i / (n - 1)), deps, dep: depOf(p, 'quantum')?.(d, 0) });
}
const RES = ['DeviceInfo', 'X-ParameterList', 'X-ProgramEdit'];
let os;
before(() => {
  if (!there) return;
  const r = spawnSync('python', ['-I', PY, OS], { input: JSON.stringify({ files: files.map(b64), patches: patches.map(valuesOf), texts: asked.map((a) => [a.p.key, a.x, a.deps]), ci: RES }), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-600));
  os = JSON.parse(r.stdout);
});

test('files of versions 4 to 15 load as on the unit', opt, () => {
  let n = 0; const bad = [];
  files.forEach((b, i) => {
    const d = F.decode(b);
    for (const [key, want] of Object.entries(os.files[i][0])) {
      const p = F.byKey.get(key);
      if (!p || p.scope > 1) continue; // two layers and settings of the unit are not read from such a file
      n++;
      const at = p.kind === 'l' && F.placesOf(p, 'quantum');
      const got = p.kind === 't' ? hex(F.getBytes(d, 0, key)) : F.getF(d, 0, key);
      const w = at ? at[Math.trunc(want + 1e-4)] : want;
      if (got !== w && !(typeof w === 'number' && Math.abs(got - w) < 3e-7)) bad.push(`v${new DataView(b.buffer).getUint32(4, true)}/${b[0x1b4]} ${key} ${got} not ${w}`);
    }
  });
  assert.deepEqual(bad.slice(0, 12), []);
  assert.ok(n > 50000, `${n}`);
});

test('a saved patch is what the unit writes', opt, () => {
  patches.forEach((d, i) => {
    const [mine, unit] = [F.encode(d).slice(0x200), un64(os.patches[i])];
    const table = F.tableOf('core').filter((p) => p.only < 2);
    const bad = table.filter((p, k) => {
      const from = 68 * k + (p.kind === 't' ? 4 : 0); // the unit leaves a text's number as it was
      return Buffer.compare(mine.subarray(from, 68 * k + 68), unit.subarray(from, 68 * k + 68));
    }).map((p) => p.key);
    assert.deepEqual(bad.slice(0, 8), []);
  });
});

test('values read as on the display', opt, () => {
  const number = (t) => Number.parseFloat(t);
  const digit = (t) => 10 ** -(/\d*\.(\d+)/.exec(t)?.[1].length ?? 0);
  let n = 0; const bad = [];
  asked.forEach(({ text, p, x, dep }, i) => {
    const want = os.texts[i];
    if (want === null || ['bpm', 'pan', 'wtpos', 'wtposk'].includes(text)) return; // written otherwise on purpose, see the doc
    const got = shown(text, x, dep);
    n++;
    // the last digit may round the other way
    if (got !== want.trim() && !(got.replace(/[-+\d.]+/, '#') === want.trim().replace(/[-+\d.]+/, '#') && Math.abs(number(got) - number(want)) <= digit(want) * 1.01)) bad.push(`${p.key} ${x} (${dep}): ${got} not ${want}`);
  });
  assert.deepEqual(bad.slice(0, 12), []);
  assert.ok(n > 1500, `${n}`);
});

test('the MIDI-CI session answers as the simulator does', opt, () => {
  const [disc, cap, ...replies] = os.ci.map(un64);
  const sim = simulate('quantum');
  const mine = sim.handle(Uint8Array.from(CI.discovery(0x1234567, 512)))[0];
  assert.deepEqual([...disc.subarray(14)], [...mine.slice(14)]);
  assert.equal(CI.parseDiscoveryReply(disc).manufacturer[0], 0x3e);
  assert.equal(cap[4], 0x31);
  const bodies = replies.map((r) => {
    const all = []; let at = 0;
    r.forEach((x, i) => { if (x === 0xf7) { all.push(CI.parsePeReply(r.subarray(at, i + 1), [0x35])); at = i + 1; } });
    const got = CI.assemble(all.filter(Boolean));
    assert.ok(got.complete);
    return got.body;
  });
  assert.equal(bodies[0].model, 'Quantum');
  const ask = (name) => { const q = CI.peGetMessage(0x1234567, CI.muidOf(mine, 6), 1, { resource: name }); return CI.assemble(sim.handle(Uint8Array.from(q)).map((m) => CI.parsePeReply(Uint8Array.from(m), [0x35]))).body; };
  assert.deepEqual(Object.keys(ask('DeviceInfo')).sort(), Object.keys(bodies[0]).sort());
  assert.deepEqual(ask('X-ParameterList').map((x) => x.controlcc), bodies[1].map((x) => x.controlcc));
  assert.equal(ask('X-ProgramEdit').currentValues.length, bodies[2].currentValues.length);
});
