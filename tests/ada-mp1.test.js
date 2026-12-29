// ADA MP-1 (js/devices/defs/ada-mp1.js): messages, controls, live edits, lost messages, loading, storing, files, translator, against the simulator.
// The unit's own OS runs in ada-mp1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/ada-mp1.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { M, F, N, unit, times } = X, { def } = M, [obj] = def.objects; Object.assign(times, { answer: 1, quick: 1, value: 1, wake: 8, edit: 4 });
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p), by = (key) => obj.params.find((p) => p.key === key), same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b)), settle = (ms = 40) => new Promise((ok) => { setTimeout(ok, ms); });
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) }));
  const u = { sim, toasts, entries, sent, traffic, ctx }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: 'ada-mp1' }, objectData: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  u.g = g; u.api = { g, ctx, data: obj.init(), toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(u.send) }; unit.target = 0; return u;
}
const LEAD = Uint8Array.of(40, 31, 20, 8, 7, 9, 10, 1, 60, 25, 1);

test('the messages: the coding of values, the checksum, all kinds', () => {
  same(X.coded([0, 0x3f, 0x40, 100]), [0, 0x3f, 0x41, 0x40, 0x41, 100]); same(X.decoded(X.coded(range(128))), range(128)); assert.equal(X.decoded([0x40]), null); same(X.askEdit(0), [0xf0, 0x0d, 0, 7, 0x7f, 0x7f, 0, 0x6e, 0xf7]);
  for (const n of [0, 63, 64, 127]) { const m = X.parse(X.oneMessage(2, n, LEAD)); assert.equal(m.what, 'one'); assert.equal(m.n, n); assert.equal(m.ch, 2); same(m.data, LEAD); assert.equal(X.parse(X.askOne(0, n)).n, n); } assert.equal(X.parse(X.editMessage(0, LEAD)).what, 'edit');
  const part = X.parse(X.partMessage(0, 8, [100, 3])); assert.equal(part.what, 'part'); same(part.data, [100, 3]); const bad = X.oneMessage(0, 5, LEAD); bad[8] ^= 1; assert.equal(X.parse(bad).what, 'broken');
  assert.equal(X.parse(X.partMessage(0, 0, [41])).what, 'broken', 'a value the unit would refuse'); assert.equal(X.parse(X.partMessage(0, 10, [1, 1])).what, 'broken', 'past the end'); assert.equal(X.parse(X.libraryMessage(0, range(N).map(() => LEAD))).list.length, N);
});

test('messages that restart or stop the unit or change its channel stay out; damaged ones too', () => {
  for (const a of [[1], [2, 0], [4, 3], [5]]) assert.match(def.skipOnSend(X.msg(0, a[0], a.slice(1))), /restart or stop/); for (const m of [X.oneMessage(0, 0, LEAD), X.askEdit(0), X.partMessage(0, 1, [3])]) assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(X.msg(0, 6, [0x7f, 1, 0, 0x41, 60])), /damaged/);
});

test('values as the unit shows them', () => {
  const d = X.initProgram(), show = (key, v) => formatParam(view(by(key), d), v); assert.equal(show('od1', 10), '1.0'); assert.equal(show('od1', 11), '1.2'); assert.equal(show('od2', 40), '10.0'); assert.equal(show('master', 11), '1.5'); assert.equal(show('bass', 0), '-16 dB'); assert.equal(show('presence', 12), '+12 dB'); assert.equal(show('rate', 0), 'Off'); assert.equal(show('rate', 25), '2.5 Hz');
  for (const p of obj.params) if (p.parse) for (let v = 0; v <= p.max; v++) assert.equal(p.parse(formatParam(p, v)), v, `${p.key} ${v}`); assert.equal(view(by('od2'), d).label, 'Overdrive 2'); d[F.voice] = 0; assert.equal(view(by('od2'), d).label, 'Compression'); assert.equal(X.summary(LEAD), 'Dist 10.0 5.5 6.0');
});

test('live: each control changes its byte; Send', async () => {
  const u = open(), d = await obj.fetch(u.api); u.g.objectData.program = d; for (const p of obj.params) { const q = view(p, d), v = q.options ? q.options.at(-1)[0] : q.max; writeParam(d, q, v); obj.sendParam(p, v, d, u.ctx).forEach(u.send); } same(u.sim.state.edit, d); obj.sendAll.build(LEAD, u.ctx).forEach(u.send); same(u.sim.state.edit, LEAD); assert.equal(obj.sendAll.memory, false); u.g.objectData.program = LEAD; await settle();
});

test('an edit without an answer: the chorus stops, the page goes again and starts it', async () => {
  const u = open(); u.sim.state.edit = Uint8Array.from(LEAD); const d = await obj.fetch(u.api); u.g.objectData.program = d; u.sim.state.lose = 5; d[F.bass] = 1; u.send(X.partMessage(0, F.bass, [1])); assert.equal(u.sim.state.edit[F.bass], 8); await settle(); same(u.sim.state.edit, d); assert.equal(unit.held, null);
  const e = Uint8Array.from(LEAD); e[0] = 3; u.g.objectData.program = e; u.sim.state.lose = 2; obj.sendAll.build(e, u.ctx).forEach(u.send); await settle(60); same(u.sim.state.edit, e); const n = u.sent.length; await settle(); assert.equal(u.sent.length, n, 'then it is quiet');
});
test('a read that gets no answer stops the chorus for a moment', async () => {
  const u = open(); u.sim.state.edit = Uint8Array.from(LEAD); u.sim.state.lose = 12; same(await X.readOne(u.api, 9), u.sim.state.programs[9]); assert.equal(u.sim.state.edit[F.rate], 0); same(await obj.fetch(u.api), LEAD); await settle(); same(u.sim.state.edit, LEAD);
  u.sim.state.protect = true; await assert.rejects(() => obj.fetch(u.api), /MIDI channel.*PROTECT/);
});
test('a unit on ALL takes SysEx on 10h only', async () => { const u = open(); u.sim.state.channel = 16; same(await obj.fetch(u.api), u.sim.state.edit); assert.equal(X.sysCh(u.ctx), 16); u.send(X.partMessage(X.sysCh(u.ctx), 0, [7])); assert.equal(u.sim.state.edit[0], 7); });

test('Edit loads the program also where the MIDI map has another; a choice on the panel is read', async () => {
  const u = open(); u.sim.state.map[7] = 9; same(await obj.slots.fetch(u.api, 0, 7), u.sim.state.programs[7]); same(u.sim.state.edit, u.sim.state.programs[7]); await obj.slots.play(u.api, 0, 20); same(u.sim.state.edit, u.sim.state.programs[20]); const names = []; await obj.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, N); assert.match(names[4], /^Dist /);
  unit.own = 0; u.sim.state.edit = Uint8Array.from(LEAD); u.traffic.forEach((f) => f({ dir: 'in', data: Uint8Array.of(0xc0, 17) })); await settle(); assert.equal(unit.target, 17); same(u.g.objectData.program, LEAD);
});

test('store: a backup first, read back, stored again when it was lost, Put back', async () => {
  const u = open(), was = Uint8Array.from(u.sim.state.programs[60]), ms = obj.slots.store(0, 60, u.ctx, LEAD); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); assert.match(obj.slots.storeQuestion(0, 60, u.ctx), /program 61\?/); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); same(u.sim.state.programs[60], LEAD); await M.putBack.run(u.api); same(u.sim.state.programs[60], was); await def.beforeWrite(u.api, ms); assert.equal(u.entries.length, 1, 'one backup for a connection');
  const handle = u.sim.handle; u.sim.handle = (b) => (b[3] === 9 ? [] : handle(b)); assert.deepEqual(await def.afterSend(u.api, [X.oneMessage(0, 3, LEAD)]), { lost: ['program 4'], unread: [] }); assert.throws(() => obj.slots.store(0, 1, u.ctx, new Uint8Array(3))); assert.equal(await def.beforeWrite(u.api, [X.editMessage(0, LEAD)]), true); assert.equal(unit.undo.length, 1, 'edits need no backup');
});

test('files: a backup, the message with all programs as single ones, another channel', () => {
  const list = def.simulate().state.programs, lib = X.libraryMessage(0, list), items = def.libraryItems([lib, X.oneMessage(0, 3, LEAD)]); assert.equal(items.length, N + 1); const out = def.rewriteOnSend(lib, { channel: 3 }); assert.equal(out.length, N); assert.equal(X.parse(out[1]).what, 'one'); assert.equal(def.rewriteOnSend(X.askEdit(X.sysCh({ channel: 0 })), { channel: 0 }), null);
  assert.match(def.sendQuestion([lib]).text, /all 128 programs/); assert.match(def.sendQuestion(items[3].msgs).text, /program 4/); assert.equal(def.sendQuestion([X.editMessage(0, LEAD)]), null); assert.match(def.describe(lib), /all 128/); assert.match(def.describe(X.msg(0, 1)), /01h/); same(obj.fromSyx([X.oneMessage(0, 3, LEAD)]), LEAD); assert.ok(def.gapAfter(X.partMessage(0, 0, [1])) > def.gapAfter(X.oneMessage(0, 1, LEAD)));
});

test('translator: exact for itself, the parts of a preamp from others', () => {
  const c = X.toCommon(LEAD); assert.equal(c.effects.distortion.type, 'Distortion Tube'); assert.equal(c.effects.eq.bands[0].gain, 4); same(X.fromCommon(c).data, LEAD); delete c.extra; const e = X.fromCommon(c).data; assert.equal(e[F.voice], 1); same(e.slice(2, 7), LEAD.slice(2, 7)); same(e.slice(F.depth, 11), LEAD.slice(F.depth, 11));
  const o = X.fromCommon({ effects: { distortion: { type: 'Clean', drive: 0.2, level: 1 }, reverb: { type: 'Hall', level: 1 } } }); assert.equal(o.data[F.voice], 2); assert.ok(o.report.dropped.some((t) => /reverb/.test(t))); assert.ok(X.wellFormed(o.data)); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
});
