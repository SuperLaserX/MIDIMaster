// ADA MP-2 (js/devices/defs/ada-mp2.js): messages, controls, live edits, loading through the MIDI map, storing, files, translator, against the simulator.
// The unit's own OS runs in ada-mp2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/ada-mp2.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { M, F, N, SIZE, unit } = X, { def } = M, [obj, mapObj] = def.objects;
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), by = (key) => obj.params.find((p) => p.key === key), same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) }));
  const u = { sim, toasts, entries, sent, traffic, ctx, deaf: 0 }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: 'ada-mp2' }, objectData: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r || u.deaf-- > 0) throw new Error('no answer'); return { raw: r }; } } };
  u.g = g; u.api = { g, ctx, data: obj.init(), toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(u.send) }; unit.target = 0; return u;
}
const edited = (name) => { const d = X.initProgram(name); d[F.voice] = 7; writeParam(d, by('drive'), 88); writeParam(d, by('eq2'), 9); d.set([7, 3], F.ctl); return d; };

test('the messages: the coding of values, the checksum, all kinds', () => {
  same(X.coded([0, 0x3f, 0x40, 0x7f, 0x80, 0xff]), [0, 0x3f, 0x41, 0x40, 0x41, 0x7f, 0x42, 1, 0, 0x42, 1, 0x7f]); same(X.decoded(X.coded(range(256))), range(256)); assert.equal(X.decoded([0x43, 1]), null); assert.equal(X.decoded([0x42, 2, 1]), null);
  same(X.askEdit(0), [0xf0, 0x0d, 0, 7, 0x7f, 0x7f, 0, 0x6e, 0xf7]); same(X.partMessage(0, 17, [100]).slice(0, 8), [0xf0, 0x0d, 0, 6, 0x7f, 1, 17, 0x41]); const d = edited('Lead');
  for (const n of [0, 63, 64, 112, 127]) { const m = X.parse(X.oneMessage(2, n, d)); assert.equal(m.what, 'one'); assert.equal(m.n, n); assert.equal(m.ch, 2); same(m.data, d); assert.equal(X.parse(X.askOne(0, n)).n, n); } assert.equal(X.parse(X.editMessage(0, d)).n, null);
  same(X.parse(X.mapMessage(0, range(N))).data, range(N)); const bad = X.oneMessage(0, 5, d); bad[20] ^= 1; assert.equal(X.parse(bad).what, 'broken'); const high = Uint8Array.from(d); high[F.drive] = 101; assert.equal(X.parse(X.oneMessage(0, 5, high)).what, 'broken');
  assert.equal(X.parse(X.partMessage(0, 23, [9])).what, 'broken', 'a value the unit would refuse'); assert.equal(X.parse(X.msg(0, 6, [0x70, 1, 4, 0x42, 1, 0])).what, 'broken', 'a number above 127 would reset the map');
});

test('messages that restart, test or silence the unit stay out; damaged ones too', () => {
  for (const a of [[1], [2, 0], [2, 1], [2, 3], [4, 3], [5], [0x0c]]) assert.match(def.skipOnSend(X.msg(0, a[0], a.slice(1))), /restart/); for (const m of [X.oneMessage(0, 0, X.initProgram()), X.askEdit(0), X.mapMessage(0, range(N)), X.partMessage(0, 17, [3])]) assert.equal(def.skipOnSend(m), null);
});

test('values as the unit shows them', () => {
  const d = X.initProgram(), t = (key) => formatParam(view(by(key), d), by(key).offset === undefined ? by(key).get(d) : d[by(key).offset]); assert.equal(t('voice'), 'Crystal Clean'); assert.equal(t('eq0'), '0 dB'); assert.equal(t('chorusrate'), '0.3 Hz'); assert.equal(t('ratio'), '1.5:1'); assert.equal(by('eq0').parse('-4 dB'), 4); assert.equal(by('tremrate').parse('3,3'), 33);
  assert.equal(view(by('od'), d).hidden, true); d[F.voice] = 6; assert.equal(view(by('od'), d).hidden, false); assert.equal(view(by('wahpedal'), d).label, 'Pedal'); d[F.wahMode] = 1; assert.equal(view(by('wahpedal'), d).label, 'Start point'); assert.equal(view(by('wahsens'), d).hidden, false); assert.equal(view(by('wahend'), d).hidden, true);
  writeParam(d, by('tremrate'), 44); assert.equal(d[F.wahRate], 44, 'one rate for the tremolo and the auto wah');
});

test('controller slots: hidden while off, limits in the units of the setting', () => {
  const d = X.initProgram(); assert.equal(view(by('s0_par'), d).hidden, true); d[F.ctl] = 7; d[F.par] = 5; assert.equal(view(by('s0_par'), d).hidden, false); const lo = view(by('s0_min'), d), hi = view(by('s0_max'), d); assert.equal(hi.format(255), '+12 dB'); assert.equal(lo.format(0), '-12 dB'); assert.equal(hi.format(hi.parse('+6 dB')), '+6 dB');
  d[F.par] = 1; assert.equal(view(by('s0_max'), d).format(129), '50'); d[F.par] = 4; assert.equal(view(by('s0_max'), d).hidden, true, 'a switch has no limits'); writeParam(d, by('s0_max'), 90); writeParam(d, by('s0_min'), 200); assert.equal(d[F.min], 90); assert.equal(X.TARGETS.length, 39);
  const u = open(); d[F.par] = 1; d.set([0], F.min); d.set([255], F.max); u.send(X.editMessage(0, d)); u.send([0xb0, 7, 127]); assert.equal(u.sim.state.edit[F.drive], 100);
});

test('live: each control changes its byte; the name; Send', async () => {
  const u = open(), d = Uint8Array.from(await obj.fetch(u.api)); for (const p of obj.params) { const q = view(p, d), v = q.options ? q.options.at(-1)[0] : q.max; writeParam(d, q, v); obj.sendParam(p, v, d, u.ctx).forEach(u.send); } same(u.sim.state.edit, d);
  obj.setName(d, 'Big Lead (4)'); obj.nameField.send(d, u.ctx).forEach(u.send); assert.equal(X.nameOf(u.sim.state.edit), 'Big Lead (4)'); const e = edited('Lead'); obj.sendAll.build(e, u.ctx).forEach(u.send); same(u.sim.state.edit, X.joined(e)); assert.equal(obj.sendAll.memory, false); assert.equal(X.nameOf(X.setName(d, 'a@b\u00e9')), 'a b');
});

test('Edit loads through the MIDI map; where the unit does not load, the program goes as an edit', async () => {
  const u = open(); u.sim.state.map[7] = 9; same(await obj.slots.fetch(u.api, 0, 9), X.joined(u.sim.state.programs[9])); assert.equal(u.sim.state.now, 9); assert.equal(X.pcFor(7), null); assert.deepEqual(obj.slots.recall(0, 7, u.ctx), []); same(await obj.slots.fetch(u.api, 0, 7), X.joined(u.sim.state.programs[7])); same(u.sim.state.edit, X.joined(u.sim.state.programs[7]));
  u.sim.state.preset = true; same(await obj.slots.fetch(u.api, 0, 20), X.joined(u.sim.state.programs[20])); assert.equal(unit.target, 20); const names = []; await obj.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, N); assert.equal(names[4], 'Demo 05');
});

test('a lost answer is asked again; no answer says what to check', async () => {
  const u = open(); u.deaf = 2; same(await obj.fetch(u.api), u.sim.state.edit); assert.equal(u.sent.length, 3); u.sim.state.protect = true; await assert.rejects(() => obj.fetch(u.api), /MIDI channel.*Memory Protect/);
});

const settle = () => new Promise((ok) => { setTimeout(ok, 5); });
test('an edit the unit loses (it then loads the program again): the page is sent again', async () => {
  const u = open(); M.watch(u.g); unit.own = 0; u.g.objectData.program = edited('Lead'); u.sim.state.lose = true; u.send(X.partMessage(0, 17, [88])); await settle(); same(u.sim.state.edit, X.joined(edited('Lead'))); assert.equal(u.sim.state.failed, false);
});
test('a program chosen on the panel is read; the answer to our own program change is not', async () => {
  const u = open(); M.watch(u.g); unit.own = 0; const n = u.sent.length; u.traffic.forEach((f) => f({ dir: 'in', data: Uint8Array.of(0xc0, 17) })); await settle(); assert.equal(unit.target, 17); same(u.sent.at(-1), X.askEdit(0)); assert.equal(u.sent.length, n + 2); u.send([0xc0, 5]); await settle(); assert.equal(u.sent.length, n + 3); assert.equal(unit.target, 5); same(obj.receive(X.editMessage(0, edited('A'))), edited('A')); assert.equal(obj.receive(X.oneMessage(0, 3, edited('A'))), null);
});

test('store: a backup first, read back, Put back', async () => {
  const u = open(), d = edited('Hall A'), was = Uint8Array.from(u.sim.state.programs[60]), ms = obj.slots.store(0, 60, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); assert.match(u.toasts[0], /20 seconds/); u.ctx.names.program = new Map([['0:60', 'Demo 61']]); assert.match(obj.slots.storeQuestion(0, 60, u.ctx, d), /"Hall A" as user program 61\? It replaces "Demo 61"/);
  ms.forEach(u.send); same(u.sim.state.programs[60], d); same(u.sim.state.edit, X.joined(d)); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); await M.putBack.run(u.api); same(u.sim.state.programs[60], was); await def.beforeWrite(u.api, ms); assert.equal(u.entries.length, 1, 'one backup for a connection');
  const handle = u.sim.handle; u.sim.handle = (b) => (b[3] === 9 ? [] : handle(b)); assert.deepEqual(await def.afterSend(u.api, [X.oneMessage(0, 3, d)]), { lost: ['program 04'], unread: [] }); assert.throws(() => obj.slots.store(0, 1, u.ctx, new Uint8Array(3)));
  assert.equal(await def.beforeWrite(u.api, [X.editMessage(0, d), X.partMessage(0, 17, [1])]), true); assert.equal(unit.undo.length, 1, 'edits need no backup');
});

test('the MIDI map: read, stored with a question, Put back', async () => {
  const u = open(), d = Uint8Array.from(await mapObj.fetch(u.api)); same(d, range(N)); d[3] = 9; assert.ok(mapObj.notLive); assert.match(mapObj.sendAll.question(), /Replace/); const ms = mapObj.sendAll.build(d, u.ctx); await def.beforeWrite(u.api, ms); ms.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); assert.equal(u.sim.state.map[3], 9); assert.equal(X.pcFor(3), null);
  await M.putBack.run(u.api); same(u.sim.state.map, range(N)); d[4] = 200; assert.throws(() => mapObj.sendAll.build(d, u.ctx)); await M.speed(true).run(u.api); assert.equal(u.sim.state.fast, true); same(await obj.fetch(u.api), u.sim.state.edit); u.ctx.channel = 4; await M.setChannel.run(u.api); assert.equal(u.sim.state.channel, 4); same(await obj.fetch(u.api), u.sim.state.edit);
});

test('files: a backup, the library message of the unit as single programs, another channel', async () => {
  const u = open(), lib = X.libraryMessage(u.sim.state), items = def.libraryItems([lib, X.oneMessage(0, 3, edited('One'))]); assert.equal(items.length, N + 2); assert.equal(items[0].object, 'map'); assert.equal(items[128].name, 'Demo 128'); const out = def.rewriteOnSend(lib, { channel: 3 }); assert.equal(out.length, N + 1); assert.equal(X.parse(out[1]).ch, 3); assert.equal(X.parse(out[1]).what, 'one'); assert.equal(def.rewriteOnSend(X.askEdit(0), { channel: 0 }), null);
  const m = def.rewriteOnSend(X.oneMessage(0, 70, edited('A')), { channel: 9 })[0]; assert.equal(X.parse(m).ch, 9); same(X.parse(m).data, edited('A')); assert.match(def.sendQuestion([lib]).text, /all 128 user programs and the MIDI map/); assert.match(def.sendQuestion(items[4].msgs).text, /user program 04/); assert.equal(def.sendQuestion([X.editMessage(0, edited('A'))]), null);
  assert.match(def.describe(lib), /all 128/); assert.match(def.describe(X.msg(0, 1)), /01h/); same(obj.fromSyx([X.oneMessage(0, 3, edited('One'))]), edited('One')); assert.ok(def.gapAfter(X.partMessage(0, 17, [1])) > def.gapAfter(X.oneMessage(0, 1, edited('A'))));
});

test('translator: exact for itself, the parts of a preamp from others', () => {
  const d = edited('Hall A'); d[F.chorus] = 1; const c = X.toCommon(d); assert.equal(c.effects.distortion.type, 'Dynamic Hi Gain'); assert.equal(c.effects.eq.bands[2].gain, 6); same(X.fromCommon(c).data, d); delete c.extra; const e = X.fromCommon(c).data; assert.equal(e[F.voice], 7); assert.equal(e[F.drive], 88); same(e.slice(F.eq, F.eq + 9), d.slice(F.eq, F.eq + 9)); same(e.slice(F.chorus, F.chorus + 3), d.slice(F.chorus, F.chorus + 3)); assert.equal(X.nameOf(e), 'Hall A');
  const o = X.fromCommon({ name: 'Trem', effects: { modulation: { type: 'TREMOLO', depth: 0.4, rate: 0.2, level: 1 }, reverb: { type: 'Hall', level: 1 } } }); assert.equal(o.data[F.trem], 1); assert.equal(o.data[F.trem + 1], 40); assert.ok(o.report.dropped.some((t) => /reverb/.test(t))); assert.ok(X.wellFormed(o.data)); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length); assert.equal(SIZE, 140);
});
