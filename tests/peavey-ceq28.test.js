// Peavey CEQ 28 (js/devices/defs/peavey-ceq28.js): messages, controls, live controllers, storing, files, translator, against the simulator.
// The unit's own OS runs in peavey-ceq28-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/peavey-ceq28.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { M, F, N, SIZE, FLAG, unit } = X, { def } = M, obj = def.objects[0];
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), by = (key) => obj.params.find((p) => p.key === key), same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() };
  const send = (m) => { sent.push(Array.from(m)); traffic.forEach((f) => f({ dir: 'out', data: Uint8Array.from(m) })); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, connected: true, entry: { id: 'peavey-ceq28' }, objectData: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  const api = { g, ctx, data: obj.init(), toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) }; unit.target = 0; return { api, g, ctx, sim, toasts, entries, sent, send, traffic };
}
const edited = (name) => { const d = X.initProgram(name); writeParam(d, view(by('b4'), d), 20); return d; };

test('the messages', () => {
  same(X.askOne(2, 5), [0xf0, 0, 0, 0x1b, 4, 2, 2, 5, 0xf7]); same(X.askAll(0), [0xf0, 0, 0, 0x1b, 4, 0, 4, 0xf7]);
  const d = edited('Hall A'), m = X.oneMessage(0, 5, d); assert.equal(m.length, 87); same(m.slice(0, 12), [0xf0, 0, 0, 0x1b, 4, 0, 1, 5, 3, 15, 3, 15]); same(X.parse(m).data, d); assert.equal(X.parse(m).n, 5);
  const all = X.allMessage(0, range(N).map(() => d)); assert.equal(all.length, 9993); assert.equal(Array.from(all.slice(7, -1)).reduce((a, v) => a + v, 0) & 127, 0, 'the nibbles and the checksum give 0'); assert.equal(X.parse(all).list.length, N); all[100] ^= 1; assert.equal(X.parse(all).what, 'broken');
  same(def.rewriteOnSend(m, { channel: 4 })[0].slice(4, 7), [4, 4, 1]); assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false);
});

test('messages for the remote control, the factory calibration and damaged dumps stay out', () => {
  for (const op of range(128)) assert.equal(!!def.skipOnSend(X.msg(0, op, op === 2 ? [1] : [])), op !== 2 && op !== 4, `command ${op}`); assert.equal(def.skipOnSend(X.oneMessage(0, 0, X.initProgram())), null); assert.match(def.skipOnSend(X.msg(0, 0x0f, [0x4a])), /factory calibration/);
});

test('faders: 25 steps in 1 dB or 0.5 dB, the byte of the unit\'s own buttons, a value between two steps stays', () => {
  const d = X.initProgram(), p = by('b3'); assert.equal(d[4], 63); for (const s of range(25)) { writeParam(d, p, s); assert.equal(readParam(d, p), s); assert.equal(d[4], 3 + 5 * s); }
  assert.equal(formatParam(view(p, d), 24), '+12 dB'); assert.equal(formatParam(view(p, d), 12), '0 dB'); assert.equal(view(p, d).parse('-3'), 9); writeParam(d, by('range'), 0); assert.equal(formatParam(view(p, d), 24), '+6.0 dB'); assert.equal(formatParam(view(p, d), 11), '-0.5 dB'); assert.equal(view(p, d).parse('-3 dB'), 6);
  d[4] = 100; assert.equal(readParam(d, p), 19); writeParam(d, p, 19); assert.equal(d[4], 100, 'the same step does not change the byte'); same(range(6).map(X.stepOf), [0, 0, 0, 0, 0, 0]); assert.deepEqual([6, 60, 61, 65, 66, 120, 121, 127].map(X.stepOf), [1, 11, 12, 12, 13, 23, 24, 24]);
  assert.equal(view(by('b0'), d).readOnly, false); writeParam(d, by('sub'), 1); assert.equal(view(by('b0'), d).readOnly, true); assert.equal(view(by('b2'), d).readOnly, undefined);
});

test('live: each fader and switch is one controller; the added program and the name wait for Store', () => {
  const u = open(), d = X.initProgram(), go = (key, v) => { writeParam(d, view(by(key), d), v); return obj.sendParam(by(key), v, d, u.ctx); };
  same(go('level', 0)[0], [0xb0, 0, 3]); same(go('b27', 24)[0], [0xb0, 28, 123]); same(go('sub', 1)[0], [0xb0, 64, 127]); same(go('range', 0)[0], [0xb0, 65, 0]); assert.equal(go('add', 1), null); assert.equal(d[F.flags], FLAG.sub | FLAG.add);
  obj.sendAll.build(d, u.ctx).forEach(u.send); same(u.sim.state.edit.slice(0, F.flags), d.slice(0, F.flags)); assert.equal(u.sim.state.edit[F.flags] & 10, FLAG.sub); assert.equal(obj.sendAll.memory, false);
  assert.equal(view(by('added'), X.initProgram()).hidden, true); const v = view(by('added'), d, { names: { program: new Map([['0:4', 'Choir']]) } }); assert.equal(v.hidden, false); assert.deepEqual(v.options[4], [4, '005 Choir']);
});

test('the panel: its faders and switches move the page; a program chosen there is read', async () => {
  const u = open(); let d = await obj.fetch(u.api); d = obj.receive(Uint8Array.of(0xb0, 3, 90), d, u.ctx); assert.equal(d[3], 90); d = obj.receive(Uint8Array.of(0xb0, 64, 127), d, u.ctx); assert.ok(d[F.flags] & FLAG.sub); d = obj.receive(Uint8Array.of(0xb0, 65, 0), d, u.ctx); assert.equal(d[F.flags] & FLAG.wide, 0);
  assert.equal(obj.receive(Uint8Array.of(0xb0, 70, 0), d, u.ctx), null); assert.equal(obj.receive(Uint8Array.of(0xb1, 3, 0), d, u.ctx), null);
  u.traffic.forEach((f) => f({ dir: 'in', data: Uint8Array.of(0xc0, 17) })); await null; assert.deepEqual(u.sent.at(-1), Array.from(X.askOne(0, 17))); assert.equal(unit.target, 17); same(obj.receive(X.oneMessage(0, 17, u.sim.state.programs[17]), d, u.ctx), u.sim.state.programs[17]); assert.equal(obj.receive(X.oneMessage(0, 18, d), d, u.ctx), null);
});

test('Get and Edit load the program and read it; no answer says what to check', async () => {
  const u = open(); same(await obj.slots.fetch(u.api, 0, 9), u.sim.state.programs[9]); assert.equal(u.sim.state.now, 9); assert.deepEqual(u.sent.map((m) => m[0]), [0xc0, 0xf0]); u.sim.state.channel = 3; await assert.rejects(() => obj.fetch(u.api), /MIDI channel.*SYS EX/);
  u.sim.state.channel = 0; const names = []; await obj.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, N); assert.equal(names[4], 'Demo 005');
});

test('store: a backup first, read back, Put back', async () => {
  const u = open(), d = edited('Hall A'), was = Uint8Array.from(u.sim.state.programs[60]), ms = obj.slots.store(0, 60, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); assert.equal(u.entries[0].bytes.length, 9993); assert.match(obj.slots.storeQuestion(0, 60, u.ctx, d), /"Hall A" as program 061\? It replaces "Demo 061"/);
  ms.forEach(u.send); same(u.sim.state.edit, d); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); await M.putBack.run(u.api); same(u.sim.state.programs[60], was); assert.equal(await obj.slots.stored(u.api, 0, 60, was), true);
  u.sim.state.programs[61] = edited('Panel'); const two = obj.slots.store(0, 61, u.ctx, d); await def.beforeWrite(u.api, two); assert.equal(u.entries.length, 1, 'one backup for a connection'); two.forEach(u.send); await M.putBack.run(u.api); assert.equal(X.nameOf(u.sim.state.programs[61]), 'Panel', 'what the panel stored comes back');
  const handle = u.sim.handle; u.sim.handle = (b) => (b[6] === 1 ? [] : handle(b)); assert.deepEqual(await def.afterSend(u.api, [X.oneMessage(0, 3, d)]), { lost: ['program 004'], unread: [] }); assert.throws(() => obj.slots.store(0, 1, u.ctx, new Uint8Array(3)));
});

test('a whole dump: its question, its parts, back again', async () => {
  const u = open(), all = X.allMessage(0, range(N).map((n) => edited(`P${n}`))), items = def.libraryItems([all, X.oneMessage(0, 3, edited('One'))]); assert.equal(items.length, N + 1); assert.equal(items[127].name, 'P127'); assert.equal(items[127].label, 'Program 128'); same(X.parse(items[5].msgs[0]).data, edited('P5'));
  assert.match(def.sendQuestion([all]).text, /all 128 programs/); assert.match(def.sendQuestion(items[3].msgs).text, /program 004/); assert.equal(def.sendQuestion([X.askAll(0)]), null); const before = u.sim.state.programs.map((x) => Uint8Array.from(x)); await def.beforeWrite(u.api, [all]); u.send(all); assert.equal(X.nameOf(u.sim.state.programs[9]), 'P9'); await M.putBack.run(u.api); assert.deepEqual(u.sim.state.programs, before);
  same(obj.fromSyx([X.oneMessage(0, 3, edited('One'))]), edited('One')); assert.match(def.describe(all), /all 128/); assert.match(def.describe(X.msg(0, 0x0f, [0x13])), /0Fh/);
});

test('Flat keeps the switches and the name', async () => {
  const u = open(); u.api.data = edited('Hall A'); u.api.data[F.flags] = FLAG.sub; await M.flat.run(u.api); const d = u.g.objectData.program; same(d.slice(0, F.flags), new Uint8Array(29).fill(63)); assert.equal(d[F.flags], FLAG.sub); assert.equal(X.nameOf(d), 'Hall A'); same(u.sim.state.edit.slice(0, 29), d.slice(0, 29));
});

test('translator: exact for itself, bands by frequency from another equalizer', () => {
  const d = edited('Hall A'), c = X.toCommon(d); assert.equal(c.effects.eq.bands[4].gain, 8); same(X.fromCommon(c).data, d); delete c.extra; const e = X.fromCommon(c).data; same(e.slice(0, 29), d.slice(0, 29)); assert.equal(X.nameOf(e), 'Hall A');
  const o = X.fromCommon({ effects: { eq: { bands: [{ hz: 100, gain: -2.5 }, { hz: 5000, gain: 4 }] }, chorus: {} } }); assert.equal(X.isWide(o.data), false); assert.equal(formatParam(view(by('b0'), o.data), readParam(o.data, by('b0'))), '-2.5 dB'); assert.equal(formatParam(view(by('b27'), o.data), readParam(o.data, by('b27'))), '+4.0 dB'); assert.ok(o.report.dropped.some((t) => /chorus/.test(t)));
  assert.equal(X.fromCommon({ effects: { eq: { bands: [{ hz: 100, gain: 20 }] } } }).data[1], 123); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length); assert.equal(SIZE, 39);
});
