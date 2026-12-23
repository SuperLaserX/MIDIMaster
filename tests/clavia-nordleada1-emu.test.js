// The Nord Lead A1 editor's own code against the unit's OS 1.36, run in Unicorn (tools/clavia/nla1_emu.py). Skipped without
// the unpacked firmware or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/clavia-nordleada1.js';
import { D } from '../js/devices/defs/clavia-nordleada1-data.js';
import * as P from '../js/devices/defs/clavia-nordleada1-params.js';

const EMU = 'tools/clavia/nla1_emu.py';
const ok = fs.existsSync('re/clavia/newer/img/Nord_Lead_A1_v1.36_main_CODE.bin') && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const [O, Q] = def.objects, { range } = { range: (n) => Array.from({ length: n }, (_, i) => i) };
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

test('programs in the four slots come back as they were sent, names too', opt, async () => {
  for (let k = 0; k < 16; k++) { const d = randomProgram(`Sound ${k} abcdefgh`.slice(0, 16)); def._test.unit.slot = k & 3; await send(O.sendAll.build(d, ctx())); const r = await ask(O.request()); assert.ok(O.match(r)); same(d, O.decode(r, ctx()), `slot ${k & 3}`); }
  def._test.unit.slot = 0;
});

test('every live edit sets its value in the chosen slot, for every value of a list and the ends of a knob', opt, async () => {
  const start = range(4).map((s) => randomProgram(`Slot ${s}`)); for (const s of range(4)) await send(D.encodeProgram(s, start[s]));
  const c = ctx(); let n = 0, messages = 0;
  for (const p of O.params) {
    const s = n++ & 3, d = start[s]; def._test.unit.slot = s;
    const values = p.options ? p.options.map(([v]) => v) : p.max > 100 && !p.signed ? [0, 1, 63, 64, 100, p.max] : [p.min, -1, 0, p.max];
    for (const v of values) { if (p.set) p.set(d, v); else d[p.offset] = v; await send(O.sendParam(p, v, d, c), 3); messages++; if (p.options?.length > 40 && v % 9) continue; same(d, await edit(s), `${p.key} = ${v}`); }
  }
  for (const s of range(4)) same(start[s], await edit(s), `slot ${s} at the end`);
  assert.ok(messages > 500); def._test.unit.slot = 0;
});

test('the texts of the editor are the unit\'s', opt, async () => {
  const t = async (items) => (await call({ text: items })).text.map((x) => x?.trim());
  assert.deepEqual(await t(range(47).map((v) => [2, 0, v])), P.WAVE_TEXT);
  assert.deepEqual(await t(range(103).map((v) => [3, 0, v])), P.CONFIGS.map(([x]) => x));
  const knob = async (kind, id, f) => assert.deepEqual(await t(range(128).map((v) => [kind, id, v])), range(128).map(f), `${kind}:${id}`);
  const d = D.initProgram(), put = (more) => { const x = d.slice(); for (const [i, v] of Object.entries(more)) x[i] = v; return send(D.encodeProgram(0, x), 8); };
  await put({ 14: 1 });
  for (const id of [2, 5, 8, 16, 17, 18, 22, 24, 28, 29, 30, 31, 32, 33]) await knob(0, id, P.ten);
  for (const id of [3, 12, 16]) await knob(1, id, P.ten);
  await knob(0, 9, (v) => (v === 127 ? 'Sus' : P.ten(v))); await knob(0, 10, (v) => (v === 127 ? 'Inf' : P.ten(v)));
  await knob(0, 39, (v) => String(P.ARP_RATE[v]).replace('f', 'f '));
  await knob(1, 6, (v) => (v < 17 ? (P.DELAY_MS[v] / 1000).toFixed(2) : String(P.DELAY_MS[v])));
  assert.deepEqual(await t(range(121).map((v) => [0, 44, v])), range(121).map(P.panText));
  for (const c of [0, 4]) { await put({ 14: c }); assert.deepEqual((await t(range(128).map((v) => [0, 18, v]))).map(Number), range(128).map(P.semitones)); }
  await put({ 6: 1, 40: 1, 54: 1 });
  await knob(0, 5, (v) => P.LFO_CLOCK[v]); await knob(0, 39, (v) => P.ARP_CLOCK[v]); await knob(1, 6, (v) => P.DELAY_CLOCK[v].replace('s', 'S'));
});
