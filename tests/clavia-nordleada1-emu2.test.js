// Second part of clavia-nordleada1-emu.test.js: stores and performances, against the unit's OS 1.36, run in Unicorn (tools/clavia/nla1_emu.py). Skipped without
// the unpacked firmware or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/clavia-nordleada1.js';
import { D } from '../js/devices/defs/clavia-nordleada1-data.js';

const EMU = 'tools/clavia/nla1_emu.py';
const ok = fs.existsSync('re/clavia/newer/img/Nord_Lead_A1_v1.36_main_CODE.bin') && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const [O, Q] = def.objects, range = (n) => Array.from({ length: n }, (_, i) => i);
let proc; const waiting = [];
const next = () => new Promise((r) => { waiting.push((l) => r(JSON.parse(l))); });
const call = (q) => { const p = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); return p; };
const list = (m) => (Array.isArray(m[0]) ? m : [m]);
const send = async (m, t = 4) => (await call({ m: list(m), t })).out;
const ask = async (m, t = 4) => { const r = await send(m, t); assert.equal(r.length, 1, 'one answer'); return r[0]; };
const edit = async (s) => D.decodeProgram(await ask(D.ask(1, s)));
const perfNow = async () => D.decodePerf(await ask(D.ask(5, 0)));
before(async () => { if (!ok) return; proc = spawn('python', ['-I', EMU], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l)); await next(); });
after(() => { proc?.stdin.end(); });

let seed = 41; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
function randomProgram(name) {
  const d = D.initProgram(); d.fill(0, D.nV, D.BODY);
  range(D.nV).forEach((i) => { if (D.real[i]) { d[i] = rnd(D.MAX[i] + 1); for (const k of [0, 1]) { const at = D.morphAt(i, k); if (at >= 0) d[at] = rnd(D.MAX[i] + 1) - d[i]; } } });
  return D.withName(D.clean(d), D.BODY, name);
}
function randomPerf(name) {
  let d = D.initPerf();
  for (const p of Q.params) if (p.perf != null) { const v = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else if (p.bits) d[p.offset] = (d[p.offset] & ~(1 << p.shift)) | (v << p.shift); else d[p.offset] = v; }
  range(4).forEach((s) => { const n = 300 + rnd(100); d[D.slotAt(s)] = n >> 8; d[D.slotAt(s) + 1] = n & 255; d.set(randomProgram('').subarray(0, D.BODY), D.PERF_SOUND + s * D.BODY); });
  d = D.withName(d, D.PERF_NAME, name); return d;
}
const same = (a, b, what) => assert.equal([...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', '), '', what);
const ctx = () => ({ channel: 0, data: {}, loaded: new Set() });

test('stores: read back byte for byte, places in every bank, nothing with Memory Protect on', opt, async () => {
  const kept = [];
  for (const [b, i] of [[0, 0], [2, 49], [7, 49], [5, 10]]) { const d = randomProgram(`P${b}-${i}`); await send(O.slots.store(b, i, ctx(), d), 8); kept.push([b, i, d]); }
  for (const [b, i, d] of kept) { const m = D.encodeStored(b, i, d); assert.deepEqual((await ask(D.ask(3, b, i))), m); }
  for (const [b, i] of [[0, 0], [3, 49], [1, 7]]) { const d = randomPerf(`Perf ${b}-${i}`); await send(Q.slots.store(b, i, ctx(), d), 10); const r = await ask(D.ask(7, b, i), 6); assert.deepEqual(r, D.encodeStoredPerf(b, i, d)); same(d, D.decodePerf(r)); }
  assert.deepEqual(await send(D.ask(3, 4, 4)), [], 'an empty place does not answer'); assert.deepEqual(await send(D.ask(7, 2, 2)), []);
  for (const n of ['a.b', 'Tom & Jerry', '~#1', '', '0123456789 -abXYZ']) { const d = D.withName(D.initProgram(), D.BODY, n); await send(D.encodeStored(4, 5, d), 8); assert.equal((await send(D.ask(3, 4, 5))).length, 1, `name "${n}"`); }
  await call({ protect: 1 }); await send(D.encodeStored(4, 4, randomProgram('No')), 8); assert.deepEqual(await send(D.ask(3, 4, 4)), []);
  await call({ protect: 0 }); await send(D.encodeStored(4, 4, randomProgram('Yes')), 8); assert.equal((await send(D.ask(3, 4, 4))).length, 1);
});

test('performances: sent to the slots in both modes; program changes load programs or performances', opt, async () => {
  const some = async (mode) => { for (let k = 0; k < 6; k++) { const d = randomPerf(`Mode ${mode} ${k}`); for (const m of Q.sendAll.build(d, ctx())) await send(m, Math.ceil(def.gapAfter(m) / 5)); await send([], 40); same(d, await perfNow(), `mode ${mode}, ${k}`); } };
  const q = randomProgram('By change'); await send(D.encodeStored(6, 12, q), 8); def._test.unit.slot = 2; await send(O.slots.recall(6, 12, ctx()), 180); same(q, await edit(2), 'a program by program change'); def._test.unit.slot = 0;
  await some(0);
  const p = randomPerf('Stored'); await send(D.encodeStoredPerf(1, 5, p), 8); await call({ perf: 1 });
  await send([[0xb0, 0, 0], [0xb0, 32, 1], [0xc0, 5]], 180); same(p, await perfNow(), 'a performance by program change');
  await some(1);
  await call({ perf: 0 });
  const c = ctx(), d = await perfNow(); c.data.performance = d; c.loaded.add('performance');
  for (const key of ['focus', 'onB', 'onD', 'hold']) { const x = Q.params.find((y) => y.key === key); for (const v of [1, 0]) { d[x.offset] = x.bits ? (d[x.offset] & ~(1 << x.shift)) | (v << x.shift) : v; await send(Q.sendParam(x, v, d, c), 3); same(d, await perfNow(), `${key} ${v}`); } }
});
