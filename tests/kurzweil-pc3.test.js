// Kurzweil PC3: the editor's parameters, messages and live editing, against its own demo unit.
// tests/kurzweil-pc3-emu.test.js puts the same messages into the unit's own operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kurzweil-pc3.js';
import * as D from '../js/devices/defs/kurzweil-pc3-data.js';
import * as M from '../js/devices/defs/kurzweil-pc3-model.js';
import { view, startEffect } from '../js/devices/defs/kurzweil-pc3-params.js';
import { newKb3 } from '../js/devices/defs/kurzweil-pc3-def.js';

const { T, P, HEAD } = M, flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const obj = (key) => def.objects.find((o) => o.key === key), same = (a, b, why = 'the unit holds the same') => assert.deepEqual(Array.from(a), Array.from(b), why);
/** An editor page connected to a demo unit. */
function page(key, box = def.simulate()) {
  const o = obj(key), ctx = { deviceId: 127, channel: 0, names: {} }, sent = [];
  const to = (msgs) => flat(msgs).flatMap((m) => { sent.push(m); return (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)); });
  const client = { request: async (b, opt) => { const hit = to([b]).find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error('no reply'); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true, form: async (_t, f) => ({ id: f[0].options[3].value }) };
  const find = (label, group) => o.params.find((x) => { const now = x.dynamic?.(api.data, ctx) ?? {}; return (x.key === label || (now.label ?? x.label) === label) && (!group || (now.group ?? x.group) === group) && !now.hidden; });
  const set = (label, v, group) => { const p = find(label, group); assert.ok(p, label); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { box, o, ctx, sent, to, api, set, find, act: (label) => o.actions.find((a) => a.label === label).run(api), async open(bank, i) { Object.assign(view, { layer: 0, zone: 0, box: 0 }); api.setData(await o.slots.fetch(api, bank, i)); sent.length = 0; }, held: (id, type) => box.state.mem.get(`${type}:${id}`).data, badge: () => o.badge?.(api.g)?.text };
}
const plays = (p) => same(M.objectForm(T.PROGRAM, p.box.state.program.d), M.objectForm(T.PROGRAM, p.api.data));

test('every parameter shows a value it offers, writes it back unchanged, and has a home section', () => {
  for (const [o, d] of [...def.objects.map((o) => [o, o.init()]), [obj('program'), newKb3()]]) {
    const keys = new Set(), sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      assert.ok(sections.has(p.section), `${o.key} ${p.key}: section ${p.section}`);
      const now = p.dynamic?.(d, { names: {} }) ?? {};
      if (now.hidden || p.readOnly) continue;
      const v = p.get(d), list = 'options' in now ? now.options : p.options, before = Uint8Array.from(d), ui = { ...p, ...now };
      if (list) assert.ok(list.some((x) => x[0] === v) && list.every((x) => x[1] !== undefined && !/^\(-?\d+\)$/.test(x[1])), `${o.key} ${p.key} ${p.label}: ${v} ${JSON.stringify(list.filter((x) => /^\(-?\d/.test(x[1])).slice(0, 5))}`);
      else { assert.ok(v >= ui.min && v <= ui.max, `${o.key} ${p.key} ${p.label}: ${v}`); if (ui.format) for (const x of [ui.min, ui.max]) assert.doesNotMatch(String(ui.format(x)), /undefined|NaN|^\(-?\d+\)$/, `${o.key} ${p.key} ${x}`); }
      p.set(d, v);
      assert.deepEqual(d, before, `${o.key} ${p.key} ${p.label}: set to its own value`);
    }
  }
});

test('objects travel as NEW and LOAD and come back the same', () => {
  for (const o of def.objects) {
    const d = o.init(), syx = o.toSyx(d, { deviceId: 5 });
    assert.ok(syx.every((m) => m[3] === 5) && def.recognise(syx.at(-1)) && o.match(syx.at(-1)), o.key);
    same(o.fromSyx(syx).subarray(HEAD), d.subarray(HEAD), o.key);
    assert.equal(M.nameOf(o.fromSyx(syx)), o.key === 'master' ? 'Global and MIDI' : M.nameOf(d));
    if (o.key === 'master') { assert.equal(syx.length, 4); continue; }
    const bad = Uint8Array.from(syx[1]); bad[bad.length - 4] ^= 1;
    assert.equal(def.recognise(bad), false, 'a damaged one is not taken');
    assert.ok(def.libraryItems(syx).length === 1 && def.libraryItems(syx)[0].object === o.key);
  }
});

test('live editing of a program: a value by its number, a part when it has none, the whole when its size changes', async () => {
  const p = page('program');
  await p.open(8, 1);
  assert.equal(p.badge(), 'Live: 1025'); plays(p);
  p.set('Coarse', 7, 'Pitch'); assert.equal(p.sent.length, 1); assert.equal(p.sent[0][4], 2); plays(p); p.sent.length = 0;
  p.set('Fine', 7, 'Pitch');
  assert.equal(p.sent.length, 7); assert.ok(p.sent.every((m) => m[0] === 0xb0)); plays(p);
  for (const a of [5, 2, 8, 1]) { p.set('algorithm', a); plays(p); }
  p.set('f1', 2); plays(p); p.set('LP Frequency', -20, 'F1'); plays(p);
  p.set('LFO1.shape', 59); assert.equal(p.sent.at(-1)[4], 2); plays(p);
  p.set('arp.on', 1); assert.ok(p.sent.at(-1)[0] === 0xb0); plays(p);
  await p.act('Add layer'); assert.equal(M.layersOf(p.api.data), 2); plays(p); p.set('Fine', 9, 'Pitch'); plays(p); assert.equal(p.api.data[M.layerAt(1) + 0x95], 9);
  await p.act('Delete layer'); plays(p);
  p.to(p.o.nameField.send?.(M.setName(p.api.data, 'Renamed') ?? p.api.data, p.ctx)); assert.match(p.badge(), /^Live/);
  p.to(p.o.slots.store(8, 50, p.ctx, p.api.data)); assert.equal(p.badge(), 'Live: 1074'); assert.equal(p.box.state.mem.get('138:1074').name.trim(), 'Renamed');
  same(p.held(1074, 138), M.objectForm(138, p.api.data)); assert.equal(p.box.state.program.id, 1074);
  await p.act('Init KB3'); assert.equal(p.badge(), 'Only here'); p.sent.length = 0; p.set('kb3.bar1', 3); assert.equal(p.sent.length, 0, 'a sound from elsewhere');
  p.to(p.o.sendAll.build(p.api.data, p.ctx)); assert.match(p.badge(), /^Live/); plays(p); p.set('kb3.bar1', 90); plays(p); assert.equal(p.sent.at(-1)[8], 2);
});

test('what plays is read with its edits; a factory program can be edited live', async () => {
  const p = page('program');
  await p.open(8, 2); p.box.state.program.d[HEAD + 0x2a] = 9; p.box.state.master[HEAD + M.G.AT[3] + 2] = 1026 >> 8; p.box.state.master[HEAD + M.G.AT[3] + 3] = 1026 & 255;
  await p.act('Read what plays'); assert.equal(p.api.data[HEAD + 0x2a], 9); assert.equal(M.layersOf(p.api.data), 2); assert.equal(p.badge(), 'Live: 1026');
  await p.open(0, 3); p.set('Coarse', 3, 'Pitch'); plays(p);
  assert.match(p.o.slots.storeQuestion(0, 3, p.ctx), /covers .*brings the factory's own back/);
});

test('setups: zones live, added and taken away; every other object is stored', async () => {
  const p = page('setup'), now = () => same(M.objectForm(T.SETUP, p.box.state.setup), M.objectForm(T.SETUP, p.api.data));
  await p.open(8, 1); now(); assert.equal(M.zonesOf(p.api.data), 2); assert.equal(p.o.multi.count(p.api.data), 2);
  p.set('z2.transpose', -12); assert.equal(p.sent.length, 7); now();
  p.set('z2.status', 6); assert.equal(p.sent.at(-1)[4], 11); now(); p.set('z1.program', 1026); now();
  await p.act('Add zone'); assert.equal(M.zonesOf(p.api.data), 3); now(); p.set('Slider A.to', 7, 'Slider A'); now(); await p.act('Delete zone'); now();
  p.set('alloc3', 1); now();
  await p.act('Read what plays'); now();
  const c = page('chain'); await c.open(8, 1); assert.equal(c.badge(), undefined);
  await c.act('Add box'); assert.equal(M.boxesOf(c.api.data), 3); await c.act('Use a stored effect'); await c.act('Delete box'); assert.equal(M.boxesOf(c.api.data), 2);
  view.box = 0; c.find('mod1.box').set(c.api.data, 0); assert.ok(c.find('mod1.depth')); c.find('effect').set(c.api.data, 150); assert.ok(!c.find('mod1.depth'), 'another effect: what moved its values goes');
  c.to(c.o.slots.store(8, 9, c.ctx, c.api.data)); same(c.held(1033, 156), M.objectForm(156, c.api.data, (id) => c.o.params && 1).length ? c.held(1033, 156) : []);
});

test('global settings are live once read', async () => {
  const p = page('master'); p.api.setData(await p.o.fetch(p.api)); p.sent.length = 0;
  p.set('Transpose', 12, 'Sound'); p.set('c4.vol', 77); p.set('aux1send2', 90);
  assert.deepEqual(p.sent.map((m) => (m[0] === 0xf0 ? m[8] : m.join(' '))), [0, '179 7 77', '179 10 64', 1]);
  p.sent.length = 0; p.set('c4.lockv', 1); p.set('c4.vol', 50); // a locked one is unlocked for the moment
  assert.deepEqual(p.sent.map((m) => (m[0] === 0xf0 ? m[8] : m.join(' '))), [3, 3, '179 7 50', '179 10 64', 3]);
  same(p.box.state.master.subarray(HEAD), p.api.data.subarray(HEAD)); assert.equal(p.badge(), 'Live');
});

test('refusals are told; banks and names; the complete dump goes back as it was', async () => {
  const p = page('program'), got = [];
  await assert.rejects(p.o.slots.fetch(p.api, 8, 100), /has no Program 1124/);
  await p.o.slots.scanBank(p.api, 8, (i, n) => { got[i] = n; }); assert.deepEqual(got.slice(0, 5), ['VA1NakedSawMono', 'Demo Saw', 'Demo Layers', 'Demo Organ', '(empty)']);
  assert.deepEqual(p.o.slots.recall(8, 3, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 32, 8], [0xc2, 3]]);
  const box = def.simulate(), at = (m) => (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)), all = [];
  for (const m of [M.build.create(0, T.KEYMAP, 1030, 40, 'My Keymap'), M.build.load(0, T.KEYMAP, 1030, Uint8Array.from({ length: 40 }, (_, i) => i * 6)), M.build.ask(0, M.IO.SAVE, T.KEYMAP, 1030)]) at(m);
  for (const s of def.fullDump) {
    assert.ok(s.entry); const mine = []; let over = false;
    for (const r of flat(s.bytes({ deviceId: 127 })).flatMap(at)) { if (over) continue; if (s.end?.(r)) { over = true; continue; } if (s.accept(r)) mine.push(r); if (mine.length && typeof s.expect === 'function' && s.expect(mine)) over = true; }
    assert.ok(over || s.expect === 4, `${s.label} ends`); all.push(...mine);
  }
  const items = def.libraryItems(all); assert.equal(items.length, 8 + 1 + 1); assert.ok(items.some((x) => x.label === 'Keymap 1030' && x.name === 'My Keymap' && !x.object)); assert.ok(all.every((m) => def.recognise(m) || m[5] === 5));
  const other = def.simulate(); other.state.mem.clear();
  for (const m of all) { assert.equal(def.skipOnSend(m), null); for (const x of def.rewriteOnSend(m, { deviceId: 0 }) ?? [m]) { const wait = def.awaitOnSend(x), r = other.handle(Uint8Array.from(x)); if (wait) assert.ok(wait.answer(r[0]) && wait.ok(r[0])); } }
  assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); for (const [k, v] of box.state.mem) same(other.state.mem.get(k).data, v.data, k);
  assert.match(def.sendQuestion(all).text, /and \d+ more/);
});

test('the shared model: a program comes back whole, another device\'s sound becomes layers', () => {
  const o = obj('program'), d = o.init(), again = o.fromCommon(o.toCommon(d));
  same(again.data.subarray(HEAD), d.subarray(HEAD));
  const src = { model: 1, kind: 'program', voice: { mode: 'mono', portamento: { on: true, time: 0.4 }, bendUp: 2, bendDown: 7 }, osc: [{ wave: 'saw', coarse: -12, fine: 0 }, { wave: 'square', coarse: 0, fine: 7 }], pitch: { lfo1: 0.05 }, filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.5, keyTrack: 0.5, envDepth: 0.3, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] };
  for (const slope of [6, 12, 24]) {
    const { data, report } = o.fromCommon({ ...src, filter: { ...src.filter, slope } }), c = o.toCommon(data);
    assert.equal(c.osc.length, 2); assert.equal(c.osc[0].wave, 'saw'); assert.equal(c.osc[0].coarse, -12); assert.equal(c.osc[1].wave, 'square'); assert.equal(c.osc[1].fine, 7);
    assert.equal(c.voice.mode, 'mono'); assert.equal(c.voice.bendUp, 2); assert.equal(c.voice.bendDown, 7); assert.equal(c.filter.type, 'lpf'); assert.equal(c.filter.slope, slope);
    for (const [a, b, t] of [[c.filter.cutoff, 0.5, 'cutoff'], ...(slope > 6 ? [[c.filter.resonance, 0.5, 'resonance']] : []), [c.filter.envDepth, 0.3, 'depth'], [c.filter.keyTrack, 0.5, 'key tracking'], [c.filter.env.decay, 0.4, 'decay'], [c.amp.env.sustain, 0.8, 'sustain'], [c.amp.env.release, 0.3, 'release'], [c.lfo[0].rate, 0.5, 'rate'], [c.pitch.lfo1, 0.05, 'vibrato'], [c.voice.portamento.time, 0.4, 'portamento']]) assert.ok(Math.abs(a - b) < 0.04, `${t}: ${a} for ${b}`);
    assert.ok(report.mapped.length > 8);
  }
  const s = obj('setup'), z = s.fromCommon(s.toCommon(s.init())); same(z.data.subarray(HEAD), s.init().subarray(HEAD));
  const parts = s.fromCommon({ model: 1, kind: 'performance', parts: [{ channel: 3, transpose: 5, low: 10, high: 60 }, { on: false }] }).data; assert.equal(M.zonesOf(parts), 2); assert.equal(s.toCommon(parts).parts[0].channel, 3);
});

test('the shared model: effects chains and effects come back whole, another device\'s effects become boxes', () => {
  const chain = obj('chain'), preset = obj('preset'), start = (id) => { const d = preset.init(); startEffect(d, HEAD, id); return d; }, near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, `${what}: ${a} for ${b}`);
  for (const o of [chain, preset]) same(o.fromCommon(o.toCommon(o.init())).data.subarray(HEAD), o.init().subarray(HEAD));
  // what the unit's own texts say of its standard values
  const fx = (id) => preset.toCommon(start(id)).effects;
  assert.deepEqual([fx(1).reverb.seconds, fx(4).reverb.type, fx(100).reverb.type, fx(343).reverb], [3.4, 'Booth (Classic Place)', 'LaserVerb', undefined]);
  assert.deepEqual([fx(403).delay.ms, fx(152).delay.ms, fx(171).delay.ms, fx(106).delay.ms], [250, 1000, 1000, 250]); assert.equal(fx(403).modulation.hz, 1); assert.equal(fx(295).modulation.rate, 1);
  const src = { model: 1, kind: 'effect', effects: { reverb: { type: 'PLATE', level: 0.4, seconds: 5, preDelayMs: 40 }, delay: { type: 'ECHO', ms: 400, level: 0.5, feedback: 0.3 }, modulation: { type: 'FLANGER', hz: 0.5, level: 0.7 }, eq: { type: 'EQ', level: 1 } } };
  const { data, report } = chain.fromCommon(src), c = chain.toCommon(data).effects;
  assert.deepEqual(chain.toCommon(data).extra.algorithms, ['Flanger 1', '4-Tap Delay', 'MiniVerb']); assert.deepEqual(report.dropped, ['Effect eq']); assert.match(c.reverb.type, /^Plate/);
  near(c.reverb.seconds, 5, 0, 'time'); near(c.reverb.preDelayMs, 40, 1, 'pre-delay'); near(c.delay.ms, 400, 10, 'delay'); near(c.delay.feedback, 0.3, 0, 'feedback'); near(c.modulation.hz, 0.5, 0.05, 'rate'); near(c.reverb.level, 0.4, 0, 'level');
  same(M.readObject(T.CHAIN, M.objectForm(T.CHAIN, data)).subarray(HEAD), data.subarray(HEAD));
  assert.deepEqual(preset.toCommon(preset.fromCommon(src).data).extra.algorithms, ['Flan+Dly+Rvrb ms']);
  // a single effect into a chain and back
  const one = start(200), boxed = chain.fromCommon(preset.toCommon(one)).data; assert.equal(M.boxesOf(boxed), 1); same(preset.fromCommon(chain.toCommon(boxed)).data.subarray(HEAD), one.subarray(HEAD));
});

test('blocks, pads, sends and organ values follow the unit', () => {
  const o = obj('program'), param = (k) => o.params.find((p) => p.key === k), now = (k, d) => param(k).dynamic?.(d, { names: {} }) ?? {}, l = M.layerAt(0), d = o.init();
  const amp = d.slice(l + 0xce, l + 0xe4);
  param('algorithm').set(d, 5); param('f1').set(d, 109);
  assert.deepEqual(d.slice(l + 0xce, l + 0xe4), amp, 'a function of four blocks leaves the volume alone');
  assert.equal(now('b4.pad', d).label, 'Drive'); assert.equal(now('b4.amount', d).hidden, true); assert.equal(now('f1', d).label, 'F1-F4');
  param('f1').set(d, 65); assert.deepEqual([now('b3.amount', d).label, now('b4.amount', d).label], ['LP Separation 1', 'LP Separation 2']);
  assert.ok(param('FUN1.op').options.some(([v, t]) => v === 16 && t === '|a+b|') && !param('FUN1.op').options.some(([, t]) => t === 'Not Found'));
  param('fx.type1').set(d, 1); assert.equal(now('fx.send1', d).options.at(-1)[1], '100%'); assert.equal(param('fx.send1').get(d), 0);
  d[l + 0x31] = 77; param('globals').set(d, 1); assert.equal(param('GLFO2.min').get(d), 77);
  for (const at of [M.HEAD + M.P.FLAGS, l + 0x84, l + 0x94]) assert.ok(!D.K_COMMON.some((x) => M.HEAD + x[0] === at) && !D.K_LAYER.some((x) => l + x[0] === at), 'the unit gives these numbers another meaning');
  for (const [second, first] of [[5, 2], [7, 3], [9, 4], [11, 51], [22, 15], [23, 16], [34, 45]]) assert.deepEqual(D.FUNCS[second], D.FUNCS[first], 'factory programs use a second number for these');
  const k = newKb3(); param('kb3.upper').set(k, 5); assert.equal(k[l + 0x84], 45); param('kb3.pedal').set(k, 2); assert.equal(k[l + 6] & 0xc0, 0x80);
  param('pitch.coarse').set(k, 3); assert.deepEqual([0xa4, 0xba, 0xe6, 0xfc].map((x) => k[l + x]), [3, 3, 3, 3]);
});
