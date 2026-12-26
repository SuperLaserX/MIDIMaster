// DigiTech VHM-5 (js/devices/defs/digitech-vhm5*.js): messages, programs, live controllers, settings, translator, against the simulator.
// The unit's own OS runs in digitech-vhm5-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../js/devices/defs/digitech-vhm5.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { def, X, P } = M, [prog, live, settings] = def.objects, { AT, V, unit, partAt } = X;
X.timing.after = 0; const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), par = (o, k) => o.params.find((p) => p.key === k);
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() };
  const send = (m) => { sent.push(Array.from(m)); X.seen('out', Uint8Array.from(m), 0); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, entry: { id: 'digitech-vhm5' }, objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = (send(m) || []).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  const api = { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) }; X.same(ctx); unit.target = 0; return { api, ctx, sim, toasts, entries, sent, send };
}

test('the frame and the text', () => {
  const m = X.programMessage(3, 5, P.initProgram('Ab-9 z')); assert.equal(m.length, 401); assert.deepEqual(Array.from(m.slice(0, 8)), [0xf0, 0, 0, 0x10, 3, 0x20, 0x41, 5]); assert.deepEqual(Array.from(m.slice(8, 14)), [12, 39, 1, 11, 0, 63]);
  assert.equal(X.nameOf(X.parse(m).data), 'Ab-9 z'); assert.ok(range(4).every((v) => { const t = P.initProgram()[partAt(v) + V.transpose]; return t > 60 && t < 69; }), 'a new program has a transpose value that the unit keeps'); assert.equal(X.CHARS.length, 64); assert.equal(X.settingsMessage(0, X.initSettings()).length, 291); assert.equal(X.allMessage(0, { settings: X.initSettings(), programs: range(128).map(() => P.initProgram()) }).length, 50467);
  assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false); assert.equal(def.rewriteOnSend(m, { channel: 0 })[0][4], 0); assert.equal(def.rewriteOnSend(m, { channel: 3 }), null); assert.equal(def.rewriteOnSend(X.settingsMessage(0, X.initSettings()), { channel: 0 })[1][6], 1);
});

test('every control writes and reads its values, and keys are used once', () => {
  X.same({ loaded: new Set() }); unit.settings = X.initSettings(); unit.settings.fill(20, X.SET.cc); unit.settings[X.SET.keych] = 3; unit.settings[X.SET.flags] = 0x78;
  const kindFor = { voicing: 1, chord: 6, count: 6, spread: 6, table: 14, bend: 8, transpose: 9, split: 10, splitnote: 10, attack: 12, release: 12, n: 7 };
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      const d = o.init(), k = /^v(\d)_([a-z]+)\d*(_\d+)?$/.exec(p.key), step = /^s(\d+)_/.exec(p.key); if (k && kindFor[k[2]] !== undefined) P.setType(d, Number(k[1]), kindFor[k[2]]); if (step) d.fill(0, AT.song, AT.song + Number(step[1]) + 1);
      const q = view(p, d, { channel: 0 }); assert.ok(!q.hidden, `${p.key} shows`); const vals = q.options ? q.options.map(([v]) => v) : [paramRange(q).min, paramRange(q).max];
      for (const v of vals.length > 70 ? [vals[0], vals.at(-1)] : vals) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${o.key} ${p.key} ${v}`); if (q.format) assert.ok(String(q.format(v)).length); }
    }
  }
});

test('kinds of harmony: values that a kind does not read rest, a factory table changed by hand becomes a custom one', () => {
  X.same({ loaded: new Set() }); unit.tables.clear(); const d = P.initProgram(), o = partAt(0); P.setType(d, 0, 14); assert.equal(X.notesKnown(d, 0), false); assert.ok(X.wellFormed(d)); assert.ok(view(par(prog, 'v0_n1_3'), d).hidden);
  const w = X.programMessage(0, 0, d); assert.equal(w[8 + o + V.notes], 63); d[o + V.table + 1] = 7; assert.equal(X.programMessage(0, 0, d)[8 + o + V.split + 1], 7); unit.tables.set(9, new Array(48).fill(60)); P.setTable(d, 0, 9); assert.equal(X.notesKnown(d, 0), true);
  writeParam(d, par(prog, 'v0_n1_3'), 5); assert.equal(X.typeOf(d, 0), 7); assert.equal(d[o + V.notes + 15], 69); assert.equal(d[o + V.notes], 60); assert.deepEqual(X.clean(d).slice(o + V.notes, o + X.PART), d.slice(o + V.notes, o + X.PART));
  P.setType(d, 0, 6); writeParam(d, view(par(prog, 'v0_spread'), d), 3); writeParam(d, par(prog, 'v0_count'), 3); assert.equal(readParam(d, par(prog, 'v0_spread')), 2); unit.tables.clear();
});

test('programs: read, names, store with a backup, Put back', async () => {
  const u = open(), d = await prog.slots.fetch(u.api, 0, 4); assert.equal(X.nameOf(d), 'Demo 5'); assert.equal(u.sim.state.variation, 0, 'loaded after the unit went to variation 4'); assert.equal(u.sim.state.now, 4);
  X.setName(d, 'Mine'); writeParam(d, par(prog, 'v1_detune2'), 74); prog.nameField[2].set(d, 'Soft'); const msgs = prog.slots.store(0, 60, u.ctx, d); assert.match(prog.slots.storeQuestion(0, 60, u.ctx, d), /"Mine" as program 61\? It replaces/);
  assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.entries.length, 1); assert.equal(u.entries[0].bytes.length, 50467); msgs.forEach(u.send); assert.deepEqual(u.sim.state.programs[60], d); assert.equal(u.sim.state.now, 60);
  const names = []; await prog.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[60], 'Mine'); assert.equal(names[127], 'Demo 128'); assert.equal(X.titleOf(d, 1), 'Soft');
  assert.deepEqual(await prog.fetch(u.api), d, 'Read takes the program that plays'); await M.putBack.run(u.api); assert.equal(X.nameOf(u.sim.state.programs[60]), 'Demo 61'); assert.equal(u.entries.length, 1, 'one backup for a connection');
  const list = u.sim.state.programs; for (let i = 0; i < 64; i++) range(4).forEach((v) => P.setType(list[i], v, 7)); u.ctx.loaded = new Set(); await X.needAll(u.api); P.setType(d, 0, 7); assert.match(prog.slots.storeQuestion(0, 100, u.ctx, d), /room for 255.*nothing will be sent/); assert.throws(() => prog.slots.store(0, 100, u.ctx, d), /room for 255/);
  for (let i = 0; i < 10; i++) range(4).forEach((v) => P.setType(unit.programs[i], v, 6));
  u.send([0xc0, 7]); assert.equal(unit.target, 7); assert.match(prog.sendAll.question(d, u.ctx), /program 8 "Demo 8"/);
});

test('settings go alone; the controllers and the key then work on the Live page', async () => {
  const u = open(), d = await settings.fetch(u.api); u.api.data = Uint8Array.from(d); const n = u.sent.length; await M.sendSettings(u.api); assert.equal(u.sent.length, n, 'nothing differs');
  assert.match(live.warning(u.ctx), /No value has a controller/); for (const [k, v] of [['cc0', 20], ['cc4', 21], ['cc9', 22], ['cc12', 23], ['keych', 3], ['keyby', 0], ['map9', 200], ['map7', 255]]) writeParam(u.api.data, par(settings, k), v);
  await M.sendSettings(u.api); assert.equal(u.sent.filter((m) => m[0] === 0xf0).at(-2).length, 291); assert.deepEqual(u.sim.state.settings, u.api.data); assert.equal(u.entries.length, 1); assert.equal(X.changeFor(200), 9); assert.equal(X.changeFor(9), null); assert.equal(live.warning(u.ctx), null);
  const l = await live.fetch(u.api); assert.equal(u.sim.state.variation, 0); const go = (k, v) => { const p = par(live, k); writeParam(l, p, v); live.sendParam(p, v, l, u.ctx).forEach(u.send); };
  go('variation', 2); assert.equal(u.sim.state.variation, 2); go('c0', 77); go('c4', 9); go('c9', 13); go('c12', 2); assert.deepEqual([V.detune, V.delay, V.volume, V.portamento].map((i) => u.sim.state.edit[i]), [77, 9, 13, 2]); assert.deepEqual(live.sendParam(par(live, 'c1'), 70, l, u.ctx), []);
  u.api.data = l; u.api.g.objectData.program = P.initProgram(); await live.actions[1].run(u.api); assert.deepEqual([V.detune, V.delay].map((i) => u.api.g.objectData.program[partAt(2) + i]), [79, 9]);
  const s = unit.settings; s[X.SET.flags] = 0x7c; assert.deepEqual(X.keyMessages(0, 1, 2).map((m) => Array.from(m)), [[0x93, 50, 100], [0x83, 50, 0]]); s[X.SET.split + 1] = 40; assert.deepEqual(X.keyMessages(0, 1, 2), []); s[X.SET.flags] = 0x7e; assert.equal(X.keyWay(0), null); s[X.SET.flags] = 0x78; s[X.SET.keych] = 0; assert.equal(X.keyWay(0), null);
  await M.putBack.run(u.api); assert.deepEqual(u.sim.state.settings, d);
  await live.actions[0].run(u.api); assert.deepEqual(Array.from(u.sim.state.settings.slice(X.SET.cc)), [...range(12).map((i) => 20 + i), 102, 103, 104, 105]); assert.equal(live.actions[0].available(), false);
});

test('files: a memory dump gives its programs; broken and unknown messages stay out', () => {
  const sim = def.simulate(), [all] = sim.handle(X.askAll(0)), items = def.libraryItems([all]); assert.equal(items.length, 129); assert.equal(items[3].name, 'Demo 4'); assert.equal(items[128].object, 'settings'); assert.match(def.sendQuestion([all]).text, /all 128 programs.*settings/); assert.match(def.describe(all), /128 programs/);
  assert.equal(def.skipOnSend(all), null); assert.match(def.skipOnSend(Uint8Array.from([...all.slice(0, 5000), 0xf7])), /not complete/); assert.ok(def.skipOnSend(X.msg(0, 0x43, 0, [1]))); const d = P.initProgram(); d[partAt(1) + V.type] = 11; assert.ok(def.skipOnSend(X.programMessage(0, 0, d))); const s = X.initSettings(); s[X.SET.keych] = 40; assert.ok(def.skipOnSend(X.settingsMessage(0, s)));
  assert.equal(def.sendQuestion([X.askAll(0)]), null); assert.equal(def.skipOnSend([0xf0, 0x7e, 0xf7]), null); assert.throws(() => prog.slots.store(0, 1, { channel: 0 }, d));
});

test('translator: exact for its own programs, voices as a chromatic harmony for others', () => {
  const d = P.initProgram('T'), c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, P.initProgram()).data, d); P.setType(d, 0, 0); const e = M.toCommon(d); delete e.extra; e.effects.harmonizer.voices[1].semitones = -5; e.effects.reverb = {};
  const r = M.fromCommon(e, P.initProgram('B')); assert.equal(X.typeOf(r.data, 0), 0); assert.equal(r.data[partAt(0) + 1], 59); assert.equal(X.nameOf(r.data), 'T'); assert.match(r.report.dropped.join(), /reverb/); assert.ok(X.wellFormed(r.data));
});
