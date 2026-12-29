// Kurzweil SP5-8: the editor's parameters, messages and live editing, against its own demo unit, where it is not the SP4-7's
// (tests/kurzweil-sp4-7.test.js). tests/kurzweil-sp5-8-emu.test.js puts the same messages into the unit's own operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-sp5-8.js';
import sp4 from '../js/devices/defs/kurzweil-sp4-7.js';
import artis from '../js/devices/defs/kurzweil-artis.js';
import pc3 from '../js/devices/defs/kurzweil-pc3.js';
import * as PC3 from '../js/devices/defs/kurzweil-pc3-model.js';
import { SP5 as M } from '../js/devices/defs/kurzweil-sp4-model.js';

const { view } = unit.X;
const { T, P, HEAD } = M, { newKb3 } = unit, flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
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
    if (o.key === 'master') { assert.equal(syx.length, 5); continue; }
    const bad = Uint8Array.from(syx[1]); bad[bad.length - 4] ^= 1;
    assert.equal(def.recognise(bad), false, 'a damaged one is not taken');
    assert.ok(def.libraryItems(syx).length === 1 && def.libraryItems(syx)[0].object === o.key);
  }
});

/** The entry values of the demo unit's edit buffer and of the page, without the controllers that move them. */
const values = (d) => { const v = [...M.vpsOf(d)], out = []; for (let i = 0; i < v.length; i += 4) out.push(v.slice(i, i + 3).join('/')); return out.sort(); };

test('live editing of a program: values by number, parts, and entry values through the list of controls', async () => {
  const p = page('program'), rest = (d) => { const x = Uint8Array.from(d); x.fill(0, HEAD + P.VPS); return M.objectForm(T.PROGRAM, x); }, plays = () => { same(rest(p.box.state.program.d), rest(p.api.data)); assert.deepEqual(values(p.box.state.program.d), values(p.api.data)); };
  await p.open(8, 0); assert.equal(p.badge(), 'Live: 1024');
  p.set('Fine', 7, 'Pitch'); assert.equal(p.sent.length, 7); assert.ok(p.sent.every((m) => m[0] === 0xb0)); p.set('Coarse', 7, 'Pitch'); assert.deepEqual([...p.sent.at(-1).slice(0, 5)], [0xf0, 7, 0x10, 127, 2]); plays();
  p.api.form = async () => ({ to: '6', name: 'Cutoff', start: '33', by: '14' }); await p.act('Add entry value'); assert.deepEqual([...M.vpsOf(p.api.data)], [1, 6, 33, 14]); plays();
  p.sent.length = 0; p.set('entry1', 90); assert.deepEqual(p.sent.map((m) => [m[4], m[8]]), [[2, 4], [2, 4], [2, 4]], 'an empty list, the entry value as first value, the list'); plays(); assert.equal(M.infoOf(p.box.state.program.d)[0].start, 33);
  p.set('entry1', -1); plays(); p.set('entryctl1', 20); assert.match(p.find('entryctl1').help, /stored and selected/);
  p.to(p.o.slots.store(8, 40, p.ctx, p.api.data)); same(p.held(1064, T.PROGRAM), M.objectForm(T.PROGRAM, p.api.data));
  p.api.form = async () => ({ to: '6' }); await p.act('Delete entry value'); assert.equal(M.vpsOf(p.api.data).length, 0); plays(); await p.act('Add layer'); await p.act('Delete layer'); plays();
  assert.ok(!p.sent.some((m) => m[4] === 2 && m[8] === 5), 'there is no part for them');
});

test('setups have 15 sliders, a pedal, two foot switches and a button, by the panel\'s names', async () => {
  const p = page('setup'), now = () => same(M.objectForm(T.SETUP, p.box.state.setup), M.objectForm(T.SETUP, p.api.data));
  await p.open(8, 0); now(); const groups = [...new Set(p.o.params.filter((x) => ['sliders', 'pedals', 'switches'].includes(x.section) && !x.view).map((x) => x.group))];
  assert.deepEqual(groups, [...Array.from({ length: 15 }, (_, i) => `Slider ${i + 1}`), 'CC Pedal', 'Foot Switch 1', 'Foot Switch 2', 'SW button']);
  const at = (key) => { const d = p.o.init(), z = p.o.init(); p.o.params.find((x) => x.key === key).set(d, 5); return [...d].findIndex((v, i) => v !== z[i]) - M.zoneAt(0); };
  assert.equal(at('Slider J.to'), 0x1b6); assert.equal(at('Slider O.to'), 0x1b6 + 5 * 0x15); for (const k of ['Slider A.to', 'Slider J.to', 'Slider O.to', 'z2.transpose']) { p.set(k, 5); now(); }
  await p.act('Read what plays'); now(); assert.ok(!sp4.objects.find((o) => o.key === 'setup').params.some((x) => /^Slider J/.test(x.key)));
});

test('the global page has what the unit\'s Global pages have, by its names', () => {
  const m = obj('master'), list = (k) => m.params.find((x) => x.key === k); for (const k of ['tune', 'velmap', 'pressmap', 'fxmode', 'sysex', 'bank', 'localkbd', 'dest', 'xpc', 'xtrans']) assert.ok(list(k), k);
  assert.equal(list('keyaction'), undefined); assert.deepEqual([list('fxmode').label, list('fxmode').options.map(([, t]) => t)], ['FX Select', ['Performance', 'Multi']]);
  const d = m.init(); list('xtrans').set(d, 1); assert.equal([...d].findIndex((v, i) => v !== m.init()[i]), HEAD + 0x40);
});

test('numbers, notes on storing, and the complete dump goes back as it was', () => {
  const p = page('program'), s = page('setup'); for (const o of [p.o, s.o]) assert.equal(o.slots.banks[0][0], 8);
  assert.deepEqual(p.o.slots.recall(8, 3, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 32, 8], [0xc2, 3]]);
  for (const x of [p, s]) { assert.doesNotMatch(x.o.slots.storeQuestion(8, 63, x.ctx), /only/); assert.match(x.o.slots.storeQuestion(8, 64, x.ctx), /1024-1087/); assert.equal(M.parse(Uint8Array.from(x.o.toSyx(x.o.init(), {})[0])).id, 1024); }
  const box = def.simulate(), at = (m) => (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)), all = [];
  for (const x of def.fullDump) {
    const mine = []; let over = false;
    for (const r of flat(x.bytes({ deviceId: 127 })).flatMap(at)) { if (over) continue; if (x.end?.(r)) { over = true; continue; } if (x.accept(r)) mine.push(r); if (mine.length && typeof x.expect === 'function' && x.expect(mine)) over = true; }
    assert.ok(over || x.expect === 5, `${x.label} ends`); all.push(...mine);
  }
  const other = def.simulate(); other.state.mem.clear();
  for (const m of all) for (const x of def.rewriteOnSend(m, { deviceId: 0 }) ?? [m]) other.handle(Uint8Array.from(x));
  assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); for (const [k, v] of box.state.mem) same(other.state.mem.get(k).data, v.data, k);
});

test('told apart from its family; programs go whole between them, setups as parts', () => {
  const inquiry = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), id = (d) => Uint8Array.from(d.simulate().handle(inquiry)[0]), of = (d, key) => d.objects.find((o) => o.key === key);
  assert.equal(def.describeIdentity(id(def)), 'SP5-8 (OS 2.20)');
  for (const d of [sp4, artis, pc3]) {
    assert.equal(def.describeIdentity(id(d)), null); assert.equal(d.describeIdentity(id(def)), null); assert.ok(!d.recognise(Uint8Array.from(obj('program').toSyx(obj('program').init(), {}).at(-1))));
    for (const key of ['program', 'chain', 'preset']) {
      const from = of(d, key), to = obj(key), x = from.setName(from.init(), 'Traveller'), there = to.fromCommon(from.toCommon(x)); assert.deepEqual(there.report.dropped ?? [], []);
      const back = from.fromCommon(to.toCommon(there.data)).data, end = key === 'program' && P.VPS ? HEAD + P.VPS : undefined; assert.deepEqual(back.subarray(HEAD, end), x.subarray(HEAD, end), key);
    }
    const s = of(d, 'setup').init(), r = obj('setup').fromCommon(of(d, 'setup').toCommon(s)); assert.equal(r.data.length, M.SIZE[T.SETUP]); assert.ok(M.zonesOf(r.data) >= 1);
  }
  const P3 = of(pc3, 'program'), one = PC3.setInfo(P3.init(), [{ cc: 6, start: 20, text: 'Cutoff' }]); one[HEAD + 0x2e] = 44; assert.equal(M.infoOf(obj('program').fromCommon(P3.toCommon(one)).data)[0].cc, 6);
});
