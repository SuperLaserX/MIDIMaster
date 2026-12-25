// Roland VR-700: the editor with its simulator. What the unit's own OS does with the messages: roland-vr700-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, dt1 } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vr700.js';
import * as fw from '../js/devices/defs/roland-vr700-fw.js';
import xk3c from '../js/devices/defs/hammond-xk3c.js';
import junod from '../js/devices/defs/roland-junod.js';

const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k, d = def) => d.objects.find((o) => o.key === k), KINDS = def.objects.map((o) => o.key), F = obj('favorite');
const parse = (m) => parseDt1(Uint8Array.from(m), T.MODEL), hex = (m) => parse(m).addr.map((x) => x.toString(16).padStart(2, '0')).join(' ');
const par = (o, group, label, section) => { const p = o.params.find((x) => x.group === group && x.label === label && (!section || x.section === section)); assert.ok(p, `${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const fits = (p, d) => { const q = shown(p, d), v = readParam(d, p); return q.hidden || (q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max); };
const split = (bytes) => { const out = []; for (let i = 0, a = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { out.push(Uint8Array.from(bytes.slice(a, i + 1))); a = i + 1; } return out; };

async function connected() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-vr700', model: 'VR-700', sysex: '41' }, def);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}

test('connecting loads the favorite that plays, the controls and the system; a favorite is loaded by its number', async () => {
  const { g, errors, api } = await connected();
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys].sort(), ['favorite', 'live', 'system']);
  const sim = def.simulate();
  for (const [bank, i] of [[0, 0], [2, 5], [7, 7]]) assert.deepEqual([...await F.slots.fetch(api('favorite'), bank, i)], [...sim.favorites[8 * bank + i]], F.slots.slotLabel(bank, i));
  assert.equal(F.slots.slotLabel(2, 5), '3-6'); assert.ok(!F.slots.writable(0) && !F.slots.store);
  g.destroy();
});

test('favorites are selected on the control channel of the unit', () => {
  assert.deepEqual(F.slots.recall(1, 2, ctx), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 10]]);
  const system = obj('system').init(); system[12] = 6;
  assert.deepEqual(F.slots.recall(0, 0, { ...ctx, loaded: new Set(['system']), data: { system } }), [[0xb6, 0, 85], [0xb6, 32, 0], [0xc6, 0]]);
});

test('every byte has one parameter, in range and in its list, with a text of its own', () => {
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), seen = new Uint8Array(o.size);
    for (const p of o.params) {
      for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
      const q = shown(p, d);
      assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), `${key} ${p.key} ${p.label}`);
      assert.ok(fits(p, d), `${key} ${p.key} ${readParam(d, p)}`);
      if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), `${key} ${p.key}`);
      if (q.options && !p.get && !p.hidden && p.fxParam === undefined && q.group !== 'Reverb' && !q.hidden) assert.equal(q.options.length, q.max - q.min + 1, `${key} ${p.key} ${p.label}: a text for every value`);
      if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${key} ${p.key} ${x}`);
    }
    assert.ok([...seen].every((n) => n === 1), `${key}: byte ${[...seen].findIndex((n) => n !== 1)}`);
  }
});

test('the drawbars stand in the order of the unit, as drawbars of 0 to 8', () => {
  const rows = F.layout[0].rows, name = (k) => F.params.find((p) => p.key === k);
  assert.deepEqual(rows.map((r) => [r.label, r.keys.map((k) => name(k).label.replace(/^\w+ /, '')).join(' ')]), [['Upper', "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'"], ['Lower', "16' 5-1/3' 8' 4' 2-2/3' 2' 1-3/5' 1-1/3' 1'"], ['Pedal', "16' 8'"]]);
  for (const p of rows.flatMap((r) => r.keys).map(name)) assert.deepEqual([p.control, p.min, p.max], ['drawbar', 0, 8]);
  assert.equal(hex(name('b_18').send(8, ctx, F.init())), '10 00 12 12');
});

test('every multi-effects type has its own settings and first values, and goes out with them; no other number ever does', () => {
  const type = par(F, 'Effect', 'Type', 'e2');
  assert.equal(type.options.length, 85); assert.equal(new Set(T.FX_NAMES).size, 85);
  let count = 0;
  for (let t = 0; t < 85; t++) {
    const d = F.init();
    writeParam(d, type, t); type.after(d, t);
    const all = F.params.filter((p) => p.fxParam !== undefined && p.section === 'e2'), given = fw.MFX[t][3].filter(Boolean), open = all.map((p) => shown(p, d)).filter((p) => !p.hidden);
    assert.equal(open.length, given.filter((p) => !p[5] || p[5][1] === given[p[5][0]][1]).length, `${t}`); count += open.length;
    assert.equal(new Set(open.map((p) => p.label)).size, open.length, `${t}: ${open.map((p) => p.label)}`);
    for (const p of F.params) if (/^Effect/.test(p.group)) assert.ok(fits(p, d), `${t} ${p.label}`);
    const m = parse(type.send(t, ctx, d));
    assert.equal(hex(type.send(t, ctx, d)), '10 00 21 4b'); assert.deepEqual([...m.data.slice(0, 2)], [t >> 4, t & 15]); assert.deepEqual([...m.data.slice(2)], T.fxFirst(t));
  }
  assert.ok(count > 850, count);
  for (const t of [85, 137, 200, 255]) {
    const d = F.init(); d.set([t >> 4, t & 15], T.E1.offset + 25);
    const sent = (l) => l.map(parse).filter((p) => p.addr[2] === 0x20 && !p.addr[3]).map((p) => p.data[25] * 16 + p.data[26]);
    assert.deepEqual(sent(T.writeParts(T.BUILT.favorite, d, 0x10)), [0], `type ${t} is not sent`);
    assert.deepEqual([...F.fromSyx([Uint8Array.from(dt1(T.MODEL, 0x10, [0x10, 0, 0x20, 0], [...d.slice(T.E1.offset, T.E1.offset + 178)]))]).slice(T.E1.offset + 25, T.E1.offset + 27)], [0, 0]);
    assert.equal(parse(type.send(t, ctx, d)).data[0] * 16 + parse(type.send(t, ctx, d)).data[1], 84);
  }
});

test('a rate or a delay is in Hz or ms, or a note, by its switch', () => {
  const d = F.init(), type = par(F, 'Effect', 'Type', 'e1');
  writeParam(d, type, 23); type.after(d, 23);
  const list = () => F.params.filter((p) => p.section === 'e1' && p.fxParam !== undefined).map((p) => [p, shown(p, d)]).filter(([, q]) => !q.hidden), rate = () => list().find(([, q]) => q.label === 'Rate')[1];
  assert.equal(rate().format(10), '0.50 Hz');
  writeParam(d, list().find(([, q]) => q.label === 'Rate mode')[0], 1);
  assert.ok(rate().options.some(([, s]) => s === '1/8.'));
});

test('sound buttons and tones are lists of the numbers and names of the unit', () => {
  const d = F.init(), [button, tone] = ['Sound button', 'Tone'].map((l) => par(F, 'Tone', l, 'e1')), names = () => shown(tone, d).options.map(([, s]) => s), at = T.E1.offset + 3;
  assert.equal(names()[0], '1 Superior Grd');
  writeParam(d, button, 5); assert.deepEqual([...d.slice(at, at + 3)], [87, 68, 0]); assert.equal(names().at(-1), '10 Doctor Solo');
  writeParam(d, button, 9); assert.equal(names().length, 275); assert.deepEqual(names().slice(9, 12).concat(names().slice(18, 21), names().at(-1)), ['10 VR House Kit', '11 STANDARD Set', '12 ROOM Set', '19 SFX Set', '20 Piano 1', '21 Piano 1w', '275 Explosion']);
  // Organ 1, MuteTrumpet1, Star Theme, Explosion, Strings
  for (const [n, bytes] of [[56, [121, 0, 16]], [146, [121, 0, 59]], [211, [121, 0, 103]], [275, [121, 3, 127]], [123, [121, 0, 48]]]) { writeParam(d, tone, T.TONES.filter((t) => t[3] === 9)[n - 1][0]); assert.deepEqual([...d.slice(at, at + 3)], bytes, `tone ${n}`); }
  assert.deepEqual([...parse(tone.send(0, ctx, d)).data], [121, 0, 48]); assert.equal(hex(tone.send(0, ctx, d)), '10 00 20 03');
  d.set([5, 6, 7], at); assert.equal(names()[0], 'Bank 5/6, program 8'); assert.ok(fits(button, d));
});

test('dumps ask for every favorite once and put back what played; files go there and back', async () => {
  assert.equal(def.fullDump.length, 3 + 64); assert.equal(new Set(def.fullDump.map((s) => s.entry).filter(Boolean)).size, 8);
  for (const s of def.fullDump.slice(3)) { const b = s.bytes(ctx); assert.deepEqual([b[2][0], b.length], [0xcf, 3 + 7]); assert.equal(s.expect, 7); }
  const files = Object.fromEntries(def.objects.map((o) => {
    const d = o.init();
    o.params.filter((p) => p.address !== undefined && !p.get && !p.hidden && p.fxParam === undefined && p.label !== 'Type').forEach((p, i) => { if (i % 3 === 0) writeParam(d, p, p.max); });
    const msgs = split(o.toSyx(d, ctx));
    assert.deepEqual([...o.fromSyx(msgs)], [...T.safe(T.BUILT[o.key], d)], o.key);
    for (const m of msgs) { assert.ok(def.recognise(m)); assert.match(def.describe(m), /VR-700 DT1/); }
    return [o.key, msgs];
  }));
  const second = split(F.toSyx(F.init(), ctx)), items = def.libraryItems([...files.favorite, ...second, ...files.system]);
  assert.deepEqual(items.map((x) => [x.label, x.object, x.msgs.length]), [['Favorite 1', 'favorite', 7], ['Favorite 2', 'favorite', 7], ['System', 'system', 3]]);
  assert.deepEqual([...F.fromSyx(items[1].msgs)], [...F.init()]);
  const sent = [], r = (messages) => ({ messages });
  await def.afterFullDump({ ctx, results: [r(files.favorite), r([]), r([])], send: async (m) => sent.push(m) }); assert.equal(sent.length, 0, 'no favorite was read');
  await def.afterFullDump({ ctx, results: [r(files.favorite), r([]), r([]), r(second)], send: async (m) => sent.push(m) }); assert.deepEqual(sent.map((m) => [...m]), files.favorite.map((m) => [...m]));
});

test('nothing goes outside the temporary favorite and the system blocks', () => {
  for (const o of def.objects) {
    const d = o.init(), places = T.BUILT[o.key].parts.map((p) => [p.address, p.address + p.size]);
    for (const p of o.params) if (!p.hidden && !T.SHAPE.includes(p)) { const m = parse(p.send(readParam(d, p), ctx, d)), a = addrToInt(m.addr); assert.ok(m.ok && places.some(([x, y]) => a >= x && a + m.data.length <= y), p.key); }
    if (o.sendAll) assert.equal(o.sendAll.memory, false);
  }
});

test('the sound controllers of the ensemble parts go out on the channel of the part, after the settings of the page', () => {
  const live = obj('live'), d = live.init(), cutoff = live.params.find((p) => p.key === 't2_74');
  assert.deepEqual([...cutoff.send(20, ctx)], [0xb4, 74, 20]);
  const system = obj('system').init(); system[9] = 11;
  assert.deepEqual([...cutoff.send(20, { ...ctx, loaded: new Set(['system']), data: { system } })], [0xbb, 74, 20]);
  writeParam(d, cutoff, 20); const all = live.sendAll.build(d, ctx); assert.equal(all.length, 1 + 16); assert.deepEqual([...all[9]], [0xb4, 74, 20]);
});

test('translators: exact between two units, sensible to and from other instruments', () => {
  const d = F.init();
  F.params.filter((p) => !p.get && !p.hidden && p.fxParam === undefined && !p.fxAssign && p.label !== 'Type').forEach((p, i) => { if (i % 5 === 0) writeParam(d, p, p.max); });
  const c = F.toCommon(d);
  assert.deepEqual([...F.fromCommon(c, F.init()).data], [...d]);
  delete c.extra;
  const back = F.fromCommon(c, F.init()).data;
  assert.deepEqual([...back.slice(T.BARS.offset, T.BARS.offset + 9)], [...d.slice(T.BARS.offset, T.BARS.offset + 9)], 'the upper drawbars');
  const organ = obj('preset', xk3c), there = organ.fromCommon(F.toCommon(F.init()), organ.init());
  assert.ok(there.report.mapped.includes('Drawbars') && there.report.mapped.includes('Leslie'));
  const home = F.fromCommon(organ.toCommon(there.data), F.init());
  assert.deepEqual([...home.data.slice(T.BARS.offset, T.BARS.offset + 9)], [8, 8, 8, 0, 0, 0, 0, 0, 0]); assert.equal(home.data[T.ORGAN.offset], 1);
  const piano = F.fromCommon({ kind: 'patch', osc: [{ wave: 'rom:Rock Piano', coarse: 12 }, { wave: 'saw' }], effects: { reverb: { type: 'Room 1', level: 0.5 }, modulation: { type: 'Phaser', level: 1 } } }, F.init());
  const tones = [T.E1, T.E2].map((e) => T.TONES.find((t) => t[0] === piano.data[e.offset + 3] * 16384 + piano.data[e.offset + 4] * 128 + piano.data[e.offset + 5])[2]);
  assert.deepEqual([tones, piano.data[T.ORGAN.offset], piano.data[T.E1.offset], piano.data[T.E1.offset + 2], piano.data[T.REV.offset], piano.data[T.E1.offset + 26]], [['Rock Piano', 'Saw Lead'], 0, 1, 65, 2, 11]);
  for (const x of [c, organ.toCommon(organ.init()), obj('patch', junod).toCommon(obj('patch', junod).init()), { kind: 'patch', osc: [] }]) { const y = F.fromCommon(x, F.init()).data; for (const p of F.params) assert.ok(fits(p, y), `${p.key} ${p.label} ${readParam(y, p)}`); }
});
