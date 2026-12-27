// Behringer Neutron: the messages, every setting's place, the demo unit, and all of it against the unit's own program 2.0.3 run
// in tools/behringer/neutron_emu.py (that part skips without the program or the emulator; both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def, { _test } from '../js/devices/defs/behringer-neutron.js';
import * as N from '../js/devices/defs/behringer-neutron-params.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const { CMD, PARAMS, OFFSET, message } = N;
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = def.objects[0], P = (key) => PARAMS.find((p) => p.key === key);
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const random = rng(28), pick = (l) => l[Math.floor(random() * l.length)];
/** Settings a Neutron can hold. */
function some() { const d = Uint8Array.from(PARAMS, (p) => pick(valuesOf(p))); for (const n of [1, 2]) if (d[OFFSET[`range${n}`]] === 3) d[OFFSET[`bypass${n}`]] = 0; return d; }

test('Neutron: packing, messages, every setting has its own bits', () => {
  for (let k = 0; k < 20; k++) { const b = Array.from({ length: 20 }, () => Math.floor(random() * 256)); eq(N.unpack(N.pack(b)).slice(0, 20), b); const d = some(); eq(N.fromBlock(N.toBlock(d)), d); eq(N.dumpOf(N.dump(3, d)), d); }
  const bits = PARAMS.flatMap((p) => Array.from({ length: p.width }, (_, i) => 16 * p.word + p.low + i));
  assert.equal(new Set(bits).size, bits.length); assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length);
  eq([...Array(128).keys()].filter((i) => !bits.includes(i)), [71, 72, 73, 126, 127], 'bits without a setting');
  assert.equal(N.dump(0, N.init()).length, 33); assert.equal(N.dumpOf(N.dump(0, N.init()).slice(0, -2).concat(0xf7)), null);
  assert.equal(N.idOf({ deviceId: 4 }), 4); assert.equal(N.idOf({ deviceId: 40 }), 127); assert.equal(N.idOf({}), 127);
});

test('Neutron: every value has a text, reads back and touches no other but the ones that go with it', () => {
  eq(obj.layout.map((x) => x.group).sort(), [...new Set(PARAMS.map((p) => p.group))].sort());
  for (const p of PARAMS) {
    const d = obj.init();
    assert.ok(p.help, p.key);
    for (const v of valuesOf(p)) {
      const was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, v)));
      d.forEach((x, i) => assert.ok(x === was[i] || i === p.offset || (p.key === 'channel' && i === OFFSET.dips), `${p.key} ${i}`));
    }
  }
  assert.deepEqual([formatParam(P('split'), 60), formatParam(P('low'), 24), formatParam(P('high'), 96), formatParam(P('glide1'), 12), formatParam(P('glide1'), 15), formatParam(P('vcfDepth'), 63)], ['C4', 'C1', 'C7', 'off', '+3 semitones', '100%']);
  const d = obj.init(); assert.equal(P('prio').dynamic(d).hidden, false); assert.equal(P('paraPrio').dynamic(d).hidden, true);
  d[OFFSET.para] = 1; assert.equal(P('prio').dynamic(d).hidden, true); assert.equal(P('paraPrio').dynamic(d).hidden, false);
  d[OFFSET.range1] = 3; assert.equal(P('bypass1').dynamic(d).readOnly, true); d[OFFSET.bypass2] = 1; assert.equal(P('range2').dynamic(d).options.length, 3);
});

function device({ tuned = true } = {}) {
  const sim = N.simulate(), said = [], sent = [];
  const g = { client: { request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(b)) if (match(null, Uint8Array.from(r)) && (tuned || r[6] !== CMD.TUNER)) return { raw: Uint8Array.from(r) }; throw new Error('No reply'); } } };
  g.ctx = { deviceId: 127, channel: 0, data: {}, loaded: new Set() };
  return { sim, said, sent, api: { g, ctx: g.ctx, toast: (t) => said.push(t) } };
}

test('Neutron: reading, changes on the unit, files, what is never sent', async () => {
  const { api, sim, said, sent } = device();
  eq(await obj.fetch(api), sim.state.d); eq(sent[0], [0xf0, 0, 0x20, 0x32, 0x28, 127, 5, 0xf7]);
  const d = some(); for (const m of obj.sendAll.build(d, api.ctx)) sim.handle(m); eq(sim.state.d, d);
  assert.match(def.link({ input: 'UM-ONE', output: 'UM-ONE' }).can.join(), /^sysex,cc,notes$/); assert.ok(def.link({ input: 'Neutron(1)', output: 'Neutron(1)' }).can.includes('reply'));
  // told by the unit
  const base = obj.init(); eq(obj.receive(message(0, CMD.SAID, 1, 0x0e, 1), base, api.ctx), Object.assign(Uint8Array.from(base), { [OFFSET.sync]: 1 }));
  assert.equal(obj.receive(message(0, CMD.SAID, 1, 0x0e, 0), base, api.ctx), null); assert.equal(obj.receive(message(0, CMD.SAID, 1, 0x3a, 7), base, api.ctx), null); assert.equal(obj.receive(message(0, CMD.SAID, 1, 0x33, 1), base, api.ctx), null);
  base[OFFSET.para] = 1; assert.equal(obj.receive(message(0, CMD.SAID, 1, 1, 3), base, api.ctx)[OFFSET.paraPrio], 3);
  // a file with the unit's own message goes back as single settings
  const file = obj.toSyx(d); assert.equal(def.recognise(file), true); eq(obj.fromSyx([file]), d); assert.deepEqual(def.rewriteOnSend(file, api.ctx), obj.sendAll.build(d, api.ctx)); assert.equal(def.libraryItems([file]).length, 1); assert.ok(def.sendQuestion([file]));
  for (const c of [[0x0b], [0x10, 0x20], [0x77]]) assert.ok(def.skipOnSend(message(127, ...c)), String(c)); assert.equal(def.skipOnSend(message(127, CMD.SET, 3, 2)), null);
  const all = [...obj.sendAll.build(d, api.ctx), ...PARAMS.flatMap((p) => valuesOf(p).map((v) => obj.sendParam(p, v, d, api.ctx))), ...def.requests.map((r) => r.bytes(api.ctx))];
  assert.ok(all.every((m) => [CMD.ASK, CMD.SET, CMD.ASK_VERSION].includes(m[6]))); assert.ok(all.every((m) => !(m[6] === CMD.SET && [0x06, 0x39].includes(m[7]))));
  // texts
  assert.equal(def.describe(message(1, CMD.SET, 0x38, 2, 4)), 'Neutron Shapes on the SHAPE knob, position 3: Sawtooth'); assert.equal(def.describe(message(1, CMD.SAID, 1, 0x3a, 2)), 'Neutron Start of the shape: 90\u00b0'); assert.equal(def.describe(message(1, CMD.VERSION, 1, 0x32, 0x2e, 0x30)), 'Neutron program 2.0');
  for (const m of all) assert.ok(!/undefined/.test(def.describe(m)));
  await _test.tuner(api); assert.match(said[0], /Oscillator 1: 109\.\d Hz \(A2 -\d+ cents\).*Note played: A3/);
  const quiet = device({ tuned: false }); await _test.tuner(quiet.api); assert.match(quiet.said[0], /hold a note/); assert.equal(N.pitchText(0), 'no signal');
});

test('Neutron: a shape or start the unit misread goes again', async () => {
  const sim = N.simulate(), hears = []; let bad = 2, sent = 0;
  const g = { loadedKeys: new Set(), client: { on: (_e, f) => hears.push(f), send: async (b) => { sent++; const m = N.parse(b); if (m.cmd === CMD.SET && m.data[0] === 0x3a && m.data[1] === 2 && bad-- > 0) b = message(127, CMD.SET, 0x3a, 2, 1); for (const r of sim.handle(b)) for (const f of hears) f(null, Uint8Array.from(r)); } } };
  g.ctx = { deviceId: 127, data: {}, loaded: g.loadedKeys, link: { key: 'usb' } };
  _test.watch(g); _test.watch(g); assert.equal(hears.length, 1);
  const go = async (out) => { for (const m of typeof out[0] === 'number' ? [out] : out) await g.client.send(m); await new Promise((r) => setTimeout(r)); };
  await go(obj.sendParam(P('phase2'), 6, null, g.ctx)); assert.equal(sim.state.d[OFFSET.phase2], 6); assert.equal(_test.stateOf(g).want.size, 0); assert.equal(sent, 6);
  // while it is on its way the page keeps what was picked
  obj.sendParam(P('phase2'), 5, null, g.ctx); assert.equal(obj.receive(N.dump(0, sim.state.d), obj.init(), g.ctx)[OFFSET.phase2], 5);
  // never taken: it ends, and the page then shows what the unit has
  bad = 99; sent = 0; await go(obj.sendParam(P('phase2'), 5, null, g.ctx)); assert.equal(sent, 8); assert.equal(_test.stateOf(g).want.size, 0); assert.equal(obj.receive(N.dump(0, sim.state.d), obj.init(), g.ctx)[OFFSET.phase2], 1);
  bad = 0; const d = some(); await go(obj.sendAll.build(d, g.ctx)); eq(sim.state.d, d); assert.equal(_test.stateOf(g).want.size, 0);
  assert.equal(typeof obj.sendParam(P('sync'), 1, null, g.ctx)[0], 'number');
});

const CHECK = 'tools/behringer/neutron_check.py', ROOTS = ['', '../../../../'];
const find = (l) => l.flatMap((f) => ROOTS.map((r) => r + f)).find((f) => fs.existsSync(f));
const BIN = find(['re/other/ab/neutron/neutron.bin', 're/behringer/neutron/neutron.bin']), TOOL = find([CHECK]);
const opt = { skip: !(BIN && TOOL && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) };
function run(cases) {
  const r = spawnSync('python', ['-I', TOOL, BIN], { input: JSON.stringify(cases, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v)), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-1500));
  const out = JSON.parse(r.stdout); for (const x of out) assert.equal(x.asserts, 0, 'its own checks');
  return out;
}

test('Neutron 2.0.3: it takes every value of every setting as shown here, and refuses the others like the demo unit', opt, () => {
  const [first] = run([[['settings'], ['send', message(127, CMD.ASK)], ['send', message(127, CMD.ASK_VERSION)]]]);
  eq(N.fromBlock(first.steps[0]), N.init(), 'a new unit'); eq(first.steps[1][0], N.dump(0, N.init())); eq(first.steps[2][0], N.simulate().handle(message(127, CMD.ASK_VERSION))[0]);
  const base = some(); base[OFFSET.range1] = 1; base[OFFSET.bypass1] = 0; base[OFFSET.range2] = 2; base[OFFSET.bypass2] = 1; base[OFFSET.dips] = 0;
  // every message there can be for a setting, on either note mode; 0A outside 0 and 1 trips its own check and is left out
  const cases = [], want = [], known = [...new Set(PARAMS.map((p) => p.address))];
  for (const para of [0, 1]) {
    const from = Uint8Array.from(base); from[OFFSET.para] = para; const list = [];
    for (const a of known) for (let v = 0; v < 128; v++) { if (a === 0x0a && v > 1) continue; if (a === 0x28 && v > 86) continue; if (P('shape0').address === a || P('phase0').address === a) { if (v < 8) for (let i = 0; i < 6; i++) list.push([a, i, v]); } else list.push([a, v]); }
    const sim = N.simulate(), steps = [['send', N.setAll(127, from).flat()]];
    for (const m of N.setAll(127, from)) sim.handle(m);
    for (const l of list.filter(([a]) => a !== 0x0f)) { sim.handle(message(127, CMD.SET, ...l)); want.push([l, Uint8Array.from(sim.state.d)]); steps.push(['send', message(127, CMD.SET, ...l), want.length & 1], ['settings']); }
    cases.push(steps);
  }
  // of a shape or a start that crosses the end of its ring the program misreads the value: why these are checked and sent again
  let k = 0, misread = 0;
  for (const c of run(cases)) for (let i = 2; i < c.steps.length; i += 2) {
    const [l, d] = want[k++], got = N.fromBlock(c.steps[i]);
    if (l.length === 3 && got.some((v, j) => v !== d[j])) { misread++; for (const p of PARAMS) if (p.address === l[0]) got[p.offset] = d[p.offset]; }
    eq(got, d, `setting ${l}`);
  }
  assert.equal(k, want.length); assert.ok(misread > 0 && misread < 8, String(misread));
});

test('Neutron 2.0.3: all settings at once, on USB and MIDI IN; kept without power', opt, () => {
  const sets = Array.from({ length: 24 }, some); let wrong = 0;
  const r = run([sets.flatMap((d, i) => [['send', N.setAll(127, d).flat(), i & 1], ['settings'], ['send', message(127, CMD.ASK)]]),
    [['send', N.setAll(127, sets[0]).flat()], ['wait', 300], ['restart'], ['settings']]]);
  sets.forEach((d, i) => { const got = N.fromBlock(r[0].steps[3 * i + 1]); for (const p of PARAMS) if (got[p.offset] !== d[p.offset]) { assert.notEqual(p.index, undefined, p.key); wrong++; d[p.offset] = got[p.offset]; } eq(N.dumpOf(r[0].steps[3 * i + 2].at(-1)), d); });
  assert.ok(wrong <= 3, String(wrong)); eq(N.fromBlock(r.at(-1).steps[3]), sets[0], 'after a restart');
});

test('Neutron 2.0.3: only its own whole messages; changes it tells of; the tuner', opt, () => {
  const d = N.init(); d[OFFSET.id] = 4; const ok = message(4, CMD.SET, 3, 9), ask = message(4, CMD.ASK);
  const wrong = [1, 2, 3, 4, 5].flatMap((i) => [ok, ask].map((m) => m.map((v, k) => (k === i ? v ^ 1 : v)))).concat([ok.slice(0, -1).concat(0x90), ok.slice(0, -2).concat(0xf7), [...ok.slice(0, -1), 1, 0xf7]]);
  const r = run([[['set', N.toBlock(d)], ['send', ok], ['settings']], [['set', N.toBlock(d)], ['send', ask], ['settings']],
    ...wrong.map((m) => [['set', N.toBlock(d)], ['send', m], ['settings']]),
    [['send', message(127, CMD.ASK)], ...PARAMS.map((p) => ['send', N.setOne(127, p, valuesOf(p).find((v) => v !== p.start))]), ['wait', 2100], ['send', message(127, CMD.SET, 0x0e, 0)]],
    [['send', message(127, CMD.ASK)], ['tuner', 9105, 4551]], [['send', message(127, CMD.ERASE)]]]);
  assert.equal(N.fromBlock(r[0].steps[2])[OFFSET.bend], 9); eq(N.dumpOf(r[1].steps[1][0]), d); assert.equal(r[1].steps[1][0][5], 4);
  wrong.forEach((m, i) => { eq(N.fromBlock(r[i + 2].steps[2]), d, `${m}`); assert.equal(r[i + 2].steps[1].length, 0); });
  const told = r[2 + wrong.length].steps; assert.equal(told.at(-1).length, 0, 'after two seconds it tells nothing');
  let page = N.init(), n = 0; const real = N.init();
  PARAMS.forEach((p, i) => { if (p.key === 'channel') real[OFFSET.dips] = 1; for (const m of told[i + 1]) { const next = N.said(m, page); if (next) { page = next; n++; } } });
  assert.ok(n > 18, String(n)); assert.equal(page[OFFSET.sync], 1); assert.equal(page[OFFSET.dips], real[OFFSET.dips]);
  const t = N.tunerOf(r.at(-2).steps[1][0]); assert.deepEqual(t.cycles, [9105, 4551]); assert.match(N.pitchText(t.cycles[0]), /^109\.8 Hz \(A2/);
  assert.equal(r.at(-1).reset, true, 'why 77 is never sent');
});
