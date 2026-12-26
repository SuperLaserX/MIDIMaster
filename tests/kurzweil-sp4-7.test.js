// Kurzweil SP4-7: the editor's parameters, messages and live editing, against its own demo unit, where it is not the PC3's
// (tests/kurzweil-pc3.test.js). tests/kurzweil-sp4-7-emu.test.js puts the same messages into the unit's own operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-sp4-7.js';
import pc3 from '../js/devices/defs/kurzweil-pc3.js';
import * as PC3 from '../js/devices/defs/kurzweil-pc3-model.js';
import { SP4 as M } from '../js/devices/defs/kurzweil-sp4-model.js';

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
/** What plays is what the editor shows; to a program without a table of entry values the unit gives its standard one. */
const plays = (p) => { const bare = (d) => { const x = Uint8Array.from(d); if (!M.vpsOf(p.api.data).length) x.fill(0, HEAD + P.VPS); return M.objectForm(T.PROGRAM, x); }; same(bare(p.box.state.program.d), bare(p.api.data)); };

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

test('live editing of a program: values by number, parts, and the table of entry values', async () => {
  const p = page('program'); await p.open(1, 0); assert.equal(p.badge(), 'Live: 128'); plays(p);
  p.set('Fine', 7, 'Pitch'); assert.equal(p.sent.length, 7); assert.ok(p.sent.every((m) => m[0] === 0xb0)); plays(p);
  p.set('Coarse', 7, 'Pitch'); assert.deepEqual([...p.sent.at(-1).slice(0, 5)], [0xf0, 7, 0x0b, 127, 2]); plays(p); await p.act('Add layer'); plays(p); await p.act('Delete layer'); plays(p);
  // no table yet: the start values count; with an entry for a control, its start value goes
  assert.equal(M.vpsOf(p.api.data).length, 0); assert.ok(p.find('start6')); assert.equal(p.find('entry1'), undefined);
  p.api.form = async () => ({ to: '6', name: 'Cutoff', start: '33', by: '14' }); await p.act('Add entry value');
  assert.deepEqual([...M.vpsOf(p.api.data)], [1, 6, 33, 14]); assert.equal(p.find('start6'), undefined); assert.ok(p.find('start13')); assert.deepEqual(M.infoOf(p.api.data), [{ cc: 6, start: 33, text: 'Cutoff' }]); assert.equal(p.find('entry1').dynamic(p.api.data).label, 'Cutoff (6)'); assert.deepEqual([...M.vpsOf(p.box.state.program.d)], [1, 6, 33, 14]);
  p.sent.length = 0; p.set('entry1', -1); assert.equal(p.sent.length, 1); assert.equal(p.sent[0][8], 5); assert.deepEqual([...M.vpsOf(p.api.data)], [1, 6, 255, 14]); p.set('entry1', 90); p.set('entryctl1', 20); plays(p);
  p.to(p.o.slots.store(1, 40, p.ctx, p.api.data)); same(p.held(168, 138), M.objectForm(138, p.api.data)); await p.act('Read what plays'); assert.deepEqual([...M.vpsOf(p.api.data)], [1, 6, 90, 20]);
  p.api.form = async () => ({ to: '6' }); await p.act('Delete entry value'); assert.equal(M.vpsOf(p.api.data).length, 0); assert.ok(p.find('start6')); assert.equal(M.infoOf(p.api.data).length, 0);
  assert.ok(!p.o.params.some((x) => x.key.startsWith('pad.')));
});

test('setups have four zones; what the unit does not have is not shown', async () => {
  const p = page('setup'), now = () => same(M.objectForm(T.SETUP, p.box.state.setup), M.objectForm(T.SETUP, p.api.data));
  await p.open(0, 64); now(); assert.equal(M.zonesOf(p.api.data), 2); p.set('z2.transpose', -12); now(); await p.act('Add zone'); await p.act('Add zone'); await p.act('Add zone'); assert.equal(M.zonesOf(p.api.data), 4); now();
  await p.act('Read what plays'); now();
  assert.deepEqual(p.o.sections.map((s) => s.label).filter((t) => /Zone|Arp|Riff/.test(t)), ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Arpeggiators', 'Riffs']);
  assert.deepEqual([...new Set(p.o.params.filter((x) => ['sliders', 'pedals', 'switches'].includes(x.section) && !x.view).map((x) => x.group))], ['Slider A', 'Slider B', 'Slider C', 'Slider D', 'Slider E', 'CC Pedal 1', 'Foot Switch 1', 'Foot Switch 2']);
  const z = p.o.params.find((x) => x.key === 'z1.dest'), d = p.o.init(); assert.deepEqual(z.options.map(([v]) => v), [1, 6, 7]); d[M.zoneAt(0) + 5] = 3; assert.equal(z.dynamic(d, p.ctx).options.length, 4);
  // the Aux FX channel goes along with the zone that has it
  const e = p.o.init(), ch = p.o.params.find((x) => x.key === 'z1.channel'); assert.equal(ch.get(e) - 1, e[HEAD + 0x1a]); ch.set(e, 9); assert.equal(e[HEAD + 0x1a], 8);
});

test('a zone of the unit\'s own setups has records behind its switches, all empty: they are left out', () => {
  const d = obj('setup').init(), form = M.objectForm(T.SETUP, d), at = M.S.COMMON + 0x41a, rec = Uint8Array.from({ length: 29 }, (_, i) => (i < 28 ? 255 : 1)), own = [...form.slice(0, at)];
  for (let k = 0; k < 8; k++) { const r = form.slice(at + 10 * k, at + 10 * k + 10); assert.deepEqual([...r.slice(0, 2)], [0, 2]); r[9] = 1; own.push(...r, ...rec); }
  own.push(...form.slice(at + 80)); same(M.readObject(T.SETUP, own).subarray(HEAD), d.subarray(HEAD)); assert.equal(M.readObject(T.SETUP, own.slice(0, 1500)), null);
});

test('numbers, banks, notes on storing, and the complete dump goes back as it was', async () => {
  const p = page('program'), s = page('setup'), banks = (o) => o.slots.banks.map(([b]) => b);
  assert.deepEqual([banks(p.o), banks(s.o)], [[1, 0, 8], [0, 8]]); assert.deepEqual(p.o.slots.recall(1, 3, { channel: 2 }), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 3]]);
  assert.match(p.o.slots.storeQuestion(1, 100, p.ctx), /up to 191/); assert.doesNotMatch(p.o.slots.storeQuestion(1, 63, p.ctx), /buttons/); assert.match(s.o.slots.storeQuestion(8, 1, s.ctx), /up to 127/);
  const id = M.parse(Uint8Array.from(p.o.toSyx(p.o.init(), { deviceId: 1 })[0])); assert.equal(id.id, 128); assert.equal(M.parse(Uint8Array.from(s.o.toSyx(s.o.init(), {})[0])).id, 64);
  const box = def.simulate(), at = (m) => (box.handle(Uint8Array.from(m)) || []).map((r) => Uint8Array.from(r)), all = [];
  for (const x of def.fullDump) {
    const mine = []; let over = false;
    for (const r of flat(x.bytes({ deviceId: 127 })).flatMap(at)) { if (over) continue; if (x.end?.(r)) { over = true; continue; } if (x.accept(r)) mine.push(r); if (mine.length && typeof x.expect === 'function' && x.expect(mine)) over = true; }
    assert.ok(over || x.expect === 5, `${x.label} ends`); all.push(...mine);
  }
  assert.equal(def.libraryItems(all).length, 8 + 1); const other = def.simulate(); other.state.mem.clear();
  for (const m of all) for (const x of def.rewriteOnSend(m, { deviceId: 0 }) ?? [m]) other.handle(Uint8Array.from(x));
  assert.deepEqual([...other.state.mem.keys()].sort(), [...box.state.mem.keys()].sort()); for (const [k, v] of box.state.mem) same(other.state.mem.get(k).data, v.data, k);
  assert.ok(!def.objects.some((o) => ['qa', 'pressure', 'intonation'].includes(o.key)) && !obj('master').params.some((x) => /^Quick|QA/.test(x.label)));
});

test('an SP4-7 and a PC3 are told apart; programs go whole between them, setups as parts', () => {
  const inquiry = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), id = (d) => Uint8Array.from(d.simulate().handle(inquiry)[0]);
  assert.equal(def.describeIdentity(id(def)), 'SP4-7 (OS 2.40)'); assert.equal(def.describeIdentity(id(pc3)), null); assert.equal(pc3.describeIdentity(id(def)), null);
  const of = (d, key) => d.objects.find((o) => o.key === key);
  for (const key of ['program', 'chain', 'preset']) {
    const from = of(pc3, key), to = of(def, key), d = from.setName(from.init(), 'Traveller'), there = to.fromCommon(from.toCommon(d)), back = from.fromCommon(to.toCommon(there.data));
    assert.deepEqual(back.data.subarray(HEAD), d.subarray(HEAD), key); assert.deepEqual(there.report.dropped ?? [], []);
  }
  // what a control starts at goes along: from the PC3's common part into the table, and back
  const P3 = of(pc3, 'program'), one = PC3.setInfo(P3.init(), [{ cc: 6, start: 20, text: 'Cutoff' }, { cc: 11, start: null, text: 'Volume' }]); one[HEAD + 0x2e] = 44;
  const four = obj('program').fromCommon(P3.toCommon(one)).data; assert.deepEqual([...M.vpsOf(four)], [1, 6, 44, 14, 1, 11, 255, 11]); four[HEAD + P.VPS + 4] = 90; assert.equal(P3.fromCommon(obj('program').toCommon(four)).data[HEAD + 0x2e], 90);
  // a chain only one of them has is told
  const d = obj('program').init(); M.put16(d, HEAD + 0x59, 1); assert.match(of(pc3, 'program').fromCommon(obj('program').toCommon(d)).report.dropped.join(), /Effects Chain 1/);
  const s = of(pc3, 'setup').init(), r = obj('setup').fromCommon(of(pc3, 'setup').toCommon(s)); assert.equal(M.zonesOf(r.data), 1); assert.equal(r.data.length, M.SIZE[T.SETUP]); assert.equal(PC3.zonesOf(s), 1);
});
