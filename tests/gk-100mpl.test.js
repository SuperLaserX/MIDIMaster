// Gallien-Krueger 100MPL (js/devices/defs/gk-100mpl.js): messages, controls, live edits through the program change map, storing, the tables, files,
// translator, against the simulator. The unit's own OS runs in gk-100mpl-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/gk-100mpl.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { M, F, N, SIZE, S, EDIT, unit } = X, { def } = M, [obj, mapObj, ctlObj, listObj, setObj] = def.objects;
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), by = (key, o = obj) => o.params.find((p) => p.key === key), same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], ctx = { channel: 3, data: {}, names: {}, loaded: new Set() }, on = {}, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) }));
  const u = { sim, toasts, entries, sent, ctx, on, deaf: 0 }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: 'gk-100mpl' }, objectData: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on: (k, f) => { on[k] = f; return () => {}; }, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r || u.deaf-- > 0) throw new Error('no answer'); return { raw: r }; } } };
  u.g = g; u.api = { g, ctx, data: obj.init(), toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(u.send) }; unit.target = 0; return u;
}
const edited = (name) => { const d = X.initProgram(name); X.setVoice(d, 4); writeParam(d, by('gain'), 44); writeParam(d, by('eq2'), -9); writeParam(d, by('tone3'), 5); return d; };

test('the messages: nibbles with the low one first, the checksum, all kinds', () => {
  const d = edited('Lead'); for (const n of [0, 7, 99]) { const raw = X.oneMessage(n, d), m = X.parse(raw); assert.equal(raw.length, 97); assert.equal(m.what, 'one'); assert.equal(m.n, n); same(m.data, d); } assert.equal(X.parse(X.oneMessage(EDIT, d)).what, 'edit');
  same(X.askProgram(5), [0xf0, 0, 0, 0x39, 1, 1, 5, 0xf7]); for (const [key, t] of Object.entries(X.TABLE)) { const a = Uint8Array.from(range(t.size), (i) => (i * 7) & 255), m = X.parse(X.tableMessage(key, a)); assert.equal(m.what, 'table'); assert.equal(m.key, key); same(m.data, a); assert.equal(X.parse(X.askTable(key)).key, key); }
  const p = X.parse(X.partMessage('map', [100])); assert.equal(p.what, 'part'); same(p.data, [100]); const bad = X.oneMessage(5, d); bad[20] ^= 1; assert.equal(X.parse(bad).what, 'broken');
});

test('messages that would write over other memory, parts and damaged ones stay out', () => {
  const d = edited('A'); for (const n of [101, 109, 127]) { const m = X.oneMessage(0, d); m[6] = n; m[95] = (m[95] + n) & 127; assert.match(def.skipOnSend(m), /damaged/); assert.match(def.skipOnSend(X.askProgram(n)), /damaged/); }
  assert.match(def.skipOnSend(X.partMessage('map', [1])), /part/); for (const op of [8, 9, 10]) assert.match(def.skipOnSend(X.msg(op, [1])), /remote control/); for (const m of [X.oneMessage(0, d), X.tableMessage('lists', new Uint8Array(124)), X.askTable('ctl')]) assert.equal(def.skipOnSend(m), null); assert.equal(def.panic, false, 'controllers above 28 write over working memory');
});

test('values as the unit shows them, and the bits behind them', () => {
  const d = X.initProgram(), t = (key) => { const p = view(by(key), d); return formatParam(p, readParam(d, p)); }; assert.equal(t('voice'), 'Clean'); assert.equal(t('tone0'), '0 dB'); assert.equal(t('loop'), 'Out'); assert.equal(t('chorus'), 'Off');
  range(5).forEach((v) => { X.setVoice(d, v); assert.equal(X.voiceOf(d), v); }); assert.equal(d[F.flags] & 0x38, 0x38); assert.equal(view(by('ratio'), d).hidden, true); X.setVoice(d, 0); assert.equal(view(by('ratio'), d).hidden, false); // the OS uses the shape with every voice
  assert.ok(!view(by('shape'), d).hidden);
  writeParam(d, by('chorus'), 2); assert.equal(d[F.more] & 0x10, 0x10); assert.equal(d[F.flags] & 1, 0); writeParam(d, by('chorus'), 1); assert.equal(X.chorusOf(d), 1); assert.equal(d[F.more] & 0x10, 0); writeParam(d, by('chorus'), 0); assert.equal(X.chorusOf(d), 0); writeParam(d, by('loop'), 1); assert.equal(d[F.flags] & 2, 0); writeParam(d, by('eq0'), -3); assert.equal(d[F.eq], 253); assert.equal(by('eq0').parse('-4 dB'), -4);
  assert.equal(view(by('outpc0'), d).hidden, true); d[F.out] = 3; assert.equal(view(by('outpc0'), d).hidden, false);
});

test('chance values from places that were never stored become values of the unit', () => {
  const d = X.clean(new Uint8Array(SIZE).fill(0xff)); assert.equal(X.nameOf(d), ''); assert.equal(X.signed(d[0]), -1); assert.equal(d[F.gain], 50); assert.equal(d[F.out], 0); assert.equal(d[43], 0); same(X.clean(d), d); const e = edited('B'); same(X.clean(e), e);
  assert.ok(X.cleanTable('map', new Uint8Array(128).fill(255)).every((v) => v < N)); assert.equal(X.cleanTable('ctl', [200])[0], 28); assert.equal(X.cleanTable('lists', new Uint8Array(124).fill(255))[30], 30); same(X.cleanTable('setup', [40, 200, 9, 7, 0, 255]), [17, 72, 0, 1, 0, 1]);
});

test('live: each control is heard, and the map and the settings are as before', async () => {
  for (const on of [0, 1]) {
    const u = open(); u.sim.state.tables.setup[S.map] = on; u.sim.state.tables.map[0] = 42; const before = JSON.stringify(u.sim.state.tables), d = Uint8Array.from(await obj.fetch(u.api));
    for (const p of obj.params) { const q = view(p, d), v = q.options ? q.options.at(-1)[0] : q.max; writeParam(d, q, v); const out = obj.sendParam(p, v, d, u.ctx); assert.equal(out.sendKey, 'program:edit'); out.forEach(u.send); same(u.sim.state.plays, X.clean(d)); } assert.equal(JSON.stringify(u.sim.state.tables), before);
    obj.setName(d, 'Big Lead (4)'); obj.nameField.send(d, u.ctx).forEach(u.send); assert.equal(X.nameOf(u.sim.state.plays), 'Big Lead (4)'); const e = edited('Lead'); obj.sendAll.build(e, u.ctx).forEach(u.send); same(u.sim.state.plays, e); assert.equal(obj.sendAll.memory, false);
  }
  const u = open(); M.watch(u.g); assert.equal(obj.sendParam(by('gain'), 1, X.initProgram(), u.ctx), null, 'nothing before the maps are read');
});

test('stopped in the middle of a change: the unit gets its map and settings back', async () => {
  const u = open(); u.sim.state.tables.map[0] = 9; const d = await obj.fetch(u.api), out = X.liveMessages(u.ctx, d); out.slice(0, 4).forEach(u.send); assert.equal(u.sim.state.tables.map[0], EDIT); u.on.stopped(); assert.equal(u.sim.state.tables.map[0], 9); assert.equal(u.sim.state.tables.setup[S.map], 0); const n = u.sent.length; u.on.stopped(); assert.equal(u.sent.length, n);
  const v = open(); v.sim.state.tables.map[0] = EDIT; await obj.fetch(v.api); assert.equal(v.sim.state.tables.map[0], 0); assert.match(v.toasts[0], /interrupted/);
});

test('interrupted at any message, also over a restart: the true map entries and settings come back at the next connection, and the page says so', async (t) => {
  const kept = new Map(), had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); } } });
  t.after(() => { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });
  for (const on of [0, 1]) for (const what of ['live', 'load']) for (let cut = 0; cut < 7; cut++) {
    const u = open(), tables = u.sim.state.tables; tables.map[0] = 9; tables.map[1] = 73; tables.setup[S.map] = on; const map = Array.from(tables.map), setup = Array.from(tables.setup), d = await obj.fetch(u.api);
    const out = what === 'live' ? X.liveMessages(u.ctx, d) : X.loadMessages(u.ctx, 33); out.slice(0, cut).forEach(u.send); const lent = map.join() !== tables.map.join() || setup.join() !== tables.setup.join();
    // the module as a new page has it: nothing in memory, only what the browser kept
    const Y = await import(`../js/devices/defs/gk-100mpl.js?${on}${what}${cut}`), v = open(); v.sim.state.tables = tables; await Y.M.programObject.fetch(v.api); same(tables.map, map); same(tables.setup, setup); assert.equal(v.toasts.length, +lent, `${on} ${what} ${cut}`); if (lent) assert.match(v.toasts[0], /interrupted.*PC 0 loads program 09, PC 1 loads program 73/);
    const w = open(); w.sim.state.tables = tables; await Y.M.mapObject.fetch(w.api); assert.equal(w.toasts.length, 0);
  }
  // each page repairs it, and a browser without the values says what to check
  for (const o of def.objects) { const u = open(); u.sim.state.tables.map.set([33, EDIT]); await o.fetch(u.api); assert.ok(u.sim.state.tables.map.slice(0, 2).every((v) => v < N)); } kept.clear(); const u = open(); u.sim.state.tables.map.set([33, EDIT]); await mapObj.fetch(u.api); same(u.sim.state.tables.map.slice(0, 2), [0, 1]); assert.match(u.toasts[0], /Check the PC map/);
});

test('Edit loads the program, with the map on or off, on the channel of the unit', async () => {
  for (const on of [0, 1]) for (const c of [17, 6]) { const u = open(); u.sim.state.tables.setup.set([c, 0, 0, on]); u.sim.state.channel = c; u.sim.state.tables.map.fill(8); same(await obj.slots.fetch(u.api, 0, 33), u.sim.state.programs[33]); same(u.sim.state.plays, u.sim.state.programs[33]); assert.ok(u.sim.state.tables.map.every((v) => v === 8)); assert.equal(unit.target, 33); }
  const u = open(); u.sim.state.tables.setup[0] = 0; await assert.rejects(() => obj.slots.fetch(u.api, 0, 1), /channel.*is off/); assert.deepEqual(obj.slots.recall(0, 1, open().ctx).length, 0);
});

test('the names: what played comes back after them; lost answers are asked again', async () => {
  const u = open(), was = edited('Mine'); await obj.fetch(u.api); obj.sendAll.build(was, u.ctx).forEach(u.send); const names = []; await obj.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, N); assert.equal(names[4], 'Demo 04'); same(u.sim.state.plays, was); u.deaf = 2; same(await obj.fetch(u.api), was); u.deaf = 9; await assert.rejects(() => obj.fetch(u.api), /Checksum Error/);
});

test('store: what it replaces goes into the library, read back, Put back', async () => {
  const u = open(), d = edited('Hall A'), was = Uint8Array.from(u.sim.state.programs[60]); await obj.fetch(u.api); const ms = obj.slots.store(0, 60, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); same(X.parse(u.entries[0].bytes).data, was); u.ctx.names.program = new Map([['0:60', 'Demo 60']]); assert.match(obj.slots.storeQuestion(0, 60, u.ctx, d), /"Hall A" as program 60\? It replaces "Demo 60"/);
  ms.forEach(u.send); same(u.sim.state.programs[60], d); same(u.sim.state.plays, d); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); await M.putBack.run(u.api); same(u.sim.state.programs[60], was);
  const handle = u.sim.handle; u.sim.handle = (b) => (X.parse(b)?.what === 'one' ? [] : handle(b)); assert.deepEqual(await def.afterSend(u.api, [X.oneMessage(3, d)]), { lost: ['program 03'], unread: [] }); assert.equal(await def.beforeWrite(u.api, X.liveMessages(u.ctx, d)), true); assert.equal(unit.undo.length, 0, 'live changes need no backup');
});

test('the tables: read, stored with a question, Put back', async () => {
  for (const [o, key] of [[mapObj, 'map'], [ctlObj, 'ctl'], [listObj, 'lists'], [setObj, 'setup']]) {
    const u = open(), d = Uint8Array.from(await o.fetch(u.api)), was = Uint8Array.from(d); assert.ok(o.notLive); assert.match(o.sendAll.question(), /Replace/); for (const p of o.params) { const q = view(p, d); if (!q.hidden) writeParam(d, q, q.options.at(-1)[0]); } if (key === 'setup') d[S.channel] = 5; const ms = o.sendAll.build(d, u.ctx); await def.beforeWrite(u.api, ms); ms.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); same(u.sim.state.tables[key], d); assert.notDeepEqual(d, was); await M.putBack.run(u.api); same(u.sim.state.tables[key], was);
  }
  const d = listObj.init(); writeParam(d, by('len1', listObj), 5); assert.equal(view(by('s1_4', listObj), d).hidden, false); assert.equal(view(by('s1_5', listObj), d).hidden, true); assert.equal(X.TARGETS.length, 29); const s = Uint8Array.of(17, 9, 0, 0, 0, 0); by('foot', setObj).set(s, 3); same(s, [17, 0, 3, 0, 0, 0]);
});

test('files: single programs and tables, unusable values, an edit buffer heard at once', async () => {
  const u = open(), a = X.oneMessage(4, edited('One')), items = def.libraryItems([a, X.tableMessage('map', new Uint8Array(128).fill(255)), X.oneMessage(EDIT, edited('Two')), X.msg(8)]); assert.deepEqual(items.map((i) => i.object), ['program', 'map', 'program', null]); assert.equal(items[0].name, 'One'); assert.equal(def.rewriteOnSend(a, u.ctx), null); const fixed = def.rewriteOnSend(X.tableMessage('map', new Uint8Array(128).fill(255)), u.ctx); assert.ok(X.parse(fixed[0]).data.every((v) => v < N));
  await obj.fetch(u.api); def.rewriteOnSend(X.oneMessage(EDIT, edited('Two')), u.ctx).forEach(u.send); assert.equal(X.nameOf(u.sim.state.plays), 'Two'); assert.match(def.sendQuestion([a]).text, /program 04/); assert.match(def.sendQuestion([a, X.tableMessage('map', new Uint8Array(128))]).text, /program 04 and the program change map/); assert.equal(def.sendQuestion([X.oneMessage(EDIT, edited('Two'))]), null);
  assert.match(def.describe(X.msg(9)), /remote control/); assert.match(def.describe(X.askProgram(EDIT)), /edit buffer/); same(obj.fromSyx([a]), edited('One')); assert.ok(def.gapAfter([0xc0, 1]) >= 450); assert.equal(def.gapAfter(a), 0);
});

test('translator: exact for itself, the parts of a preamp from others', () => {
  const d = edited('Hall A'); writeParam(d, by('chorus'), 1); const c = X.toCommon(d); assert.equal(c.effects.distortion.type, 'Overdrive 4'); assert.equal(c.effects.eq.bands[2].gain, -9); same(X.fromCommon(c).data, d); delete c.extra; const e = X.fromCommon(c).data; assert.equal(X.voiceOf(e), 4); assert.equal(e[F.gain], 44); same(e.slice(F.eq, F.eq + 7), d.slice(F.eq, F.eq + 7)); assert.equal(X.chorusOf(e), 1); assert.equal(X.nameOf(e), 'Hall A');
  const o = X.fromCommon({ name: 'Trem', effects: { modulation: { type: 'TREMOLO', depth: 0.4, rate: 0.2, level: 1 }, reverb: { type: 'Hall', level: 1 } } }); assert.equal(o.data[F.trem], 10); assert.equal(o.data[F.rate], 10); assert.ok(o.report.dropped.some((t) => /reverb/.test(t))); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
});
