// Kurzweil PC4, K2700, K2088: the editors' parameters, messages and live editing, against their own demo units.
// tests/kurzweil-pc4-emu.test.js puts the same messages into the units' own operating systems.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../js/devices/defs/kurzweil-pc4-model.js';
import { unit as PC4 } from '../js/devices/defs/kurzweil-pc4.js';
import { unit as K2700 } from '../js/devices/defs/kurzweil-k2700.js';
import { unit as K2088 } from '../js/devices/defs/kurzweil-k2088.js';

const { M, TYPE } = K, { T, P, HEAD } = M, ALL = [PC4, K2700, K2088];
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const same = (a, b, why = 'the unit holds the same') => assert.deepEqual(Array.from(a), Array.from(b), why);
/** An editor page connected to a demo unit. */
function page(key, unit = PC4, box = unit.def.simulate()) {
  const { def, X } = unit, o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, sent = [];
  const to = (msgs) => flat(msgs).flatMap((m) => { sent.push(m); return (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)); });
  const client = { request: async (b, opt) => { const hit = to([b]).find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true, form: async (_t, f) => ({ id: f[0].options[3].value }) };
  const param = (k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, k); return p; };
  const set = (k, v) => { const p = param(k); assert.ok(!p.dynamic?.(api.data, ctx)?.hidden, `${k} is shown`); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { box, o, ctx, sent, to, api, set, param, act: (label) => o.actions.find((a) => a.label === label).run(api), async open(bank, i) { Object.assign(X.view, { layer: 0, zone: 0, box: 0 }); api.setData(await o.slots.fetch(api, bank, i)); sent.length = 0; }, held: (id, type) => box.state.mem.get(`${type}:${id}`).data, badge: () => o.badge?.(api.g)?.text };
}
/** What plays is what the page shows, but for FM voices and CC sequences: those are heard once stored. */
const holds = (type, unit, shown, why) => {
  const x = Uint8Array.from(unit), from = (at, len) => x.set(shown.subarray(at, at + len), at);
  if (type === T.PROGRAM) from(HEAD + K.Q.CC, K.Q.VPS - K.Q.CC); else for (let z = 0; z < M.zonesOf(shown); z++) from(M.zoneAt(z) + K.Z.CC, K.CC.SIZE);
  same(M.objectForm(type, x), M.objectForm(type, shown), why);
};
const plays = (p, why) => holds(T.PROGRAM, p.box.state.program.d, p.api.data, why);

for (const unit of ALL) test(`${unit.def.unitId}: every parameter shows a value it offers, writes it back unchanged, and has a home section`, () => {
  const { def } = unit, kinds = def.objects.map((o) => [o, o.init()]), program = def.objects.find((o) => o.key === 'program');
  for (const [o, d] of [...kinds, [program, unit.newKb3()], [program, unit.newFmProgram()]]) {
    const keys = new Set(), sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`);
      const now = p.dynamic?.(d, { names: {} }) ?? {};
      if (now.hidden || p.readOnly) continue;
      const v = p.get(d), list = 'options' in now ? now.options : p.options, before = Uint8Array.from(d), ui = { ...p, ...now };
      if (list) assert.ok(list.some((x) => x[0] === v) && list.every((x) => x[1] !== undefined && !/^\(-?\d+\)$/.test(x[1])), `${o.key} ${p.key} ${p.label}: ${v} ${JSON.stringify(list.filter((x) => /^\(-?\d/.test(x[1])).slice(0, 5))} of ${JSON.stringify(list.slice(0, 4))}`);
      else { assert.ok(v >= ui.min && v <= ui.max, `${o.key} ${p.key} ${p.label}: ${v}`); if (ui.format) for (const x of [ui.min, ui.max]) assert.doesNotMatch(String(ui.format(x)), /undefined|NaN|^\(-?\d+\)$/, `${o.key} ${p.key} ${x}`); }
      p.set(d, v);
      assert.deepEqual(d, before, `${o.key} ${p.key} ${p.label}: set to its own value`);
    }
  }
});

for (const [unit, product] of [[PC4, 1], [K2700, 2], [K2088, 7]]) test(`${unit.def.unitId}: objects travel as NEW and LOAD with the unit's own number and come back the same`, () => {
  const { def } = unit;
  for (const o of def.objects) {
    const d = o.init(), syx = o.toSyx(d, { deviceId: 5 });
    assert.ok(syx.every((m) => m[2] === 0x46 && m[3] === product && m[4] === 5) && def.recognise(syx.at(-1)) && o.match(syx.at(-1)), o.key);
    for (const other of ALL) if (other !== unit) assert.ok(!syx.some((m) => other.def.recognise(m)), 'another model\'s are not its own');
    same(o.fromSyx(syx).subarray(HEAD), d.subarray(HEAD), o.key);
    if (o.key === 'master') { assert.equal(syx.length, 6); continue; }
    const bad = Uint8Array.from(syx[1]); bad[bad.length - 4] ^= 1; assert.equal(def.recognise(bad), false, 'a damaged one is not taken');
    assert.ok(def.libraryItems(syx).length === 1 && def.libraryItems(syx)[0].object === o.key);
  }
  assert.deepEqual([...def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]], [0xf0, 0x7e, 0x7f, 6, 2, 7, 0x46, 0, product, 0, 0x34, 0x2e, 0x35, 0x33, 0xf7]);
});

test('live editing of a program, its layers and the organ', async () => {
  const p = page('program');
  await p.open(16, 1); assert.equal(p.badge(), 'Live: 2049'); plays(p);
  for (const [k, v] of [['pitch.coarse', 7], ['algorithm', 5], ['algorithm', 1], ['f1', 2], ['LFO1.shape', 3]]) { p.set(k, v); plays(p); assert.equal(p.sent.at(-1)[5], 2, k); }
  p.sent.length = 0; p.set('arp.on', 1); assert.ok(p.sent.length); plays(p);
  await p.act('Add layer'); assert.equal(M.layersOf(p.api.data), 2); plays(p); await p.act('Delete layer'); plays(p);
  p.to(p.o.slots.store(16, 50, p.ctx, M.setName(p.api.data, 'Renamed') ?? p.api.data)); assert.equal(p.badge(), 'Live: 2098'); assert.equal(p.box.state.mem.get('138:2098').name.trim(), 'Renamed');
  await p.act('Init KB3'); assert.equal(p.badge(), 'Only here'); p.sent.length = 0; p.set('kb3.bar1', 3); assert.equal(p.sent.length, 0, 'a sound from elsewhere');
  p.to(p.o.sendAll.build(p.api.data, p.ctx)); assert.match(p.badge(), /^Live/); plays(p); p.set('kb3.bar1', 90); plays(p);
  await p.act('Init FM'); assert.ok(K.isFm(p.api.data, M.layerAt(0)));
});

test('what plays is read with its edits', async () => {
  const p = page('program'); await p.open(16, 4); p.box.state.program.d[HEAD + 0x2a] = 9; M.put16(p.box.state.master, HEAD + M.G.AT[3] + 2, 2052);
  await p.act('Read what plays'); assert.equal(p.api.data[HEAD + 0x2a], 9); assert.equal(p.badge(), 'Live: 2052'); same(M.objectForm(T.PROGRAM, p.api.data), M.objectForm(T.PROGRAM, p.box.state.program.d), 'FM voices too');
});

test('multis: zones live, controllers and switches opened, added and taken away', async () => {
  const p = page('setup'), now = (why) => holds(T.SETUP, p.box.state.setup, p.api.data, why);
  await p.open(16, 1); now('opened'); assert.equal(M.zonesOf(p.api.data), 2); assert.equal(p.o.multi.count(p.api.data), 2);
  for (const [k, v] of [['z2.transpose', -12], ['z2.status', 3], ['z1.program', 2050], ['arp.on', 1], ['Slider 9.mode', 0], ['Slider 9.to', 7], ['Slider 9.entry', 64], ['Slider 9.mode', 255], ['sw.mode', 1], ['sw.mode', 0], ['sw.mode', 255]]) { p.set(k, v); now(k); }
  await p.act('Add zone'); assert.equal(M.zonesOf(p.api.data), 3); now('added'); await p.act('Delete zone'); now('deleted'); await p.act('Read what plays'); now('read');
});

test('banks, names, and the complete dump goes back as it was', async () => {
  const p = page('program'), got = [];
  await assert.rejects(p.o.slots.fetch(p.api, 16, 100), /has no Program 2148/);
  await p.o.slots.scanBank(p.api, 16, (i, n) => { got[i] = n; }); assert.deepEqual(got.slice(1, 6), ['Demo Saw', 'Demo Layers', 'Demo Organ', 'Demo FM', '(empty)']);
  const chains = page('chain').o.slots.banks; assert.equal(chains.find(([b]) => b === 16)[1], '2048-2175, factory', 'the unit has effects chains of its own there'); assert.equal(p.o.slots.banks.find(([b]) => b === 16)[1], '2048-2175');
  const { def } = PC4, box = def.simulate(), at = (m) => (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)), all = [];
  for (const m of [M.build.create(0, T.KEYMAP, 2300, 40, 'My Keymap'), M.build.load(0, T.KEYMAP, 2300, Uint8Array.from({ length: 40 }, (_, i) => i * 6)), M.build.ask(0, M.IO.SAVE, T.KEYMAP, 2300)]) at(m);
  for (const s of def.fullDump) {
    assert.ok(s.entry); const mine = []; let over = false;
    for (const r of flat(s.bytes({ deviceId: 127 })).flatMap(at)) { if (over) continue; if (s.end?.(r)) { over = true; continue; } if (s.accept(r)) mine.push(r); if (mine.length && typeof s.expect === 'function' && s.expect(mine)) over = true; }
    assert.ok(over || s.expect === 6, `${s.label} ends`); all.push(...mine);
  }
  const items = def.libraryItems(all); assert.equal(items.length, 10 + 1 + 1); assert.ok(items.some((x) => x.label === 'Keymap 2300' && x.name === 'My Keymap' && !x.object));
  const other = def.simulate(); other.state.mem.clear();
  for (const m of all) { assert.equal(def.skipOnSend(m), null); for (const x of def.rewriteOnSend(m, { deviceId: 0 }) ?? [m]) { const wait = def.awaitOnSend(x), r = other.handle(Uint8Array.from(x)); if (wait) assert.ok(wait.answer(r[0]) && wait.ok(r[0])); } }
  assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); for (const [k, v] of box.state.mem) same(other.state.mem.get(k).data, v.data, k);
});

test('the shared model: sounds go from one of the three to another whole, and another device\'s becomes layers', () => {
  const o = (u, key) => u.def.objects.find((x) => x.key === key);
  for (const [key, make] of [['program', PC4.newKb3], ['program', PC4.newFmProgram], ['setup', PC4.newSetup]]) { const d = make(); for (const u of ALL) same(o(u, key).fromCommon(o(PC4, key).toCommon(d)).data.subarray(HEAD), d.subarray(HEAD), `${key} to ${u.def.unitId}`); }
  const src = { model: 1, kind: 'program', voice: { mode: 'mono', portamento: { on: true, time: 0.4 }, bendUp: 2, bendDown: 7 }, osc: [{ wave: 'saw', coarse: -12, fine: 0 }, { wave: 'square', coarse: 0, fine: 7 }], pitch: { lfo1: 0.05 }, filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.5, keyTrack: 0.5, envDepth: 0.3, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] };
  const { data, report } = o(PC4, 'program').fromCommon(src), c = o(PC4, 'program').toCommon(data);
  assert.equal(c.osc.length, 2); assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.osc[1].fine, 7); assert.equal(c.voice.mode, 'mono'); assert.equal(c.filter.type, 'lpf');
  for (const [a, b, t] of [[c.filter.cutoff, 0.5, 'cutoff'], [c.filter.resonance, 0.5, 'resonance'], [c.filter.env.decay, 0.4, 'decay'], [c.amp.env.sustain, 0.8, 'sustain'], [c.lfo[0].rate, 0.5, 'rate']]) assert.ok(Math.abs(a - b) < 0.04, `${t}: ${a} for ${b}`);
  assert.ok(report.mapped.length > 8); assert.ok(M.objectForm(T.PROGRAM, data).length);
  const parts = o(PC4, 'setup').fromCommon({ model: 1, kind: 'performance', parts: [{ channel: 3, transpose: 5, low: 10, high: 60 }, { on: false }] }).data; assert.equal(M.zonesOf(parts), 2); assert.equal(o(PC4, 'setup').toCommon(parts).parts[0].channel, 3);
  const fx = { model: 1, kind: 'effect', effects: { reverb: { type: 'PLATE', level: 0.4, seconds: 2, preDelayMs: 40 }, delay: { type: 'ECHO', ms: 400, level: 0.5, feedback: 0.3 } } };
  const r = o(PC4, 'chain').fromCommon(fx), back = o(PC4, 'chain').toCommon(r.data).effects; assert.ok(back.reverb && back.delay); assert.ok(Math.abs(back.delay.ms - 400) <= 10);
});
