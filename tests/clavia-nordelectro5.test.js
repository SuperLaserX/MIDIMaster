// Nord Electro 5: controls, messages, reads through the simulator, files, translators. The unit's own OS is run in
// tests/clavia-nordelectro5-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordelectro5.js';
import * as D from '../js/devices/defs/clavia-nordelectro5-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P] = def.objects;
const par = (k) => { const p = P.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const shown = (k, d) => { const p = view(par(k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
function open() {
  const sim = def.simulate(), ctx = { channel: 0, data: {}, deviceId: 0x7f };
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) sim.handle(Array.from(m)); },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, ctx, api };
}

test('the values fill the dump without overlap, and controls reach all but the ones the unit has no name for', () => {
  const used = new Uint8Array(D.SIZE * 8), touched = new Uint8Array(D.SIZE * 8);
  for (const f of Object.values(D.FIELDS)) for (let i = 0; i < f.bits; i++) { assert.equal(used[f.at + i], 0, `${f.id} overlaps`); used[f.at + i] = 1; }
  for (const p0 of P.params) for (const start of [0, 1]) for (const end of ['min', 'max']) {
    const d = P.init(); if (start) for (const f of Object.values(D.FIELDS)) D.setBits(d, f, f.max);
    const was = Uint8Array.from(d), p = view(p0, d), v = paramRange(p)[end]; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
    for (let i = 0; i < D.SIZE; i++) { const x = d[i] ^ was[i]; for (let b = 0; b < 8; b++) if (x & (128 >> b)) touched[i * 8 + b] = 1; }
  }
  const left = Object.values(D.FIELDS).filter((f) => !D.range(f.bits).some((i) => touched[f.at + i])).map((f) => f.id);
  assert.deepEqual(left, ['xCommon', 'xB3', 'pVib1', 'pPerc1', 'pVib2', 'pPerc2']); // the Pipe organ has neither vibrato nor percussion
  assert.equal(new Set(P.params.map((p) => p.key)).size, P.params.length);
  const groups = new Set(P.layout.map((l) => l.group)); for (const p of P.params) assert.ok(groups.has(p.group), p.group);
});

test('shown values and what is hidden', () => {
  const d = P.init(), w = (id, v) => D.write(d, id, v);
  assert.equal(shown('lower', d), 'Piano'); assert.equal(shown('mix', d), '50.0/50.0'); w('mix', 127); assert.equal(shown('mix', d), '0.0/50.0'); w('mix', 8); assert.equal(shown('mix', d), '50.0/6.2');
  assert.notEqual(shown('b11', d), null); assert.equal(shown('bass11', d), null); assert.equal(shown('v11', d), null); w('organ', 1); assert.notEqual(shown('bass12', d), null); assert.notEqual(shown('b11', d), null);
  w('organ', 4); assert.equal(shown('b11', d), null); assert.equal(shown('f11', d), 'On'); assert.equal(shown('f21', d), 'Off'); assert.equal(shown('vibF', d), 'Light/Slow'); w('organ', 2); assert.equal(shown('third', d), null); assert.equal(shown('perc1', d), null);
  w('release', 64); assert.equal(shown('release', d), 'Sustain'); w('release', 0); assert.equal(view(par('release'), d).label, 'Decay'); assert.equal(shown('release', d), '3.0ms'); w('release', 65); assert.equal(view(par('release'), d).label, 'Release'); assert.equal(shown('release', d), '3.0ms');
  w('tempo', 110); assert.equal(shown('tempo', d), '140bpm(x4)'); w('tempo', 111); assert.equal(shown('tempo', d), '99ms'); w('tempo', 127); assert.equal(shown('tempo', d), '20ms'); w('sample', 158); assert.equal(shown('sample', d), 'F9'); w('sample', 99); assert.equal(shown('sample', d), 'A0');
  w('rate2', 127); w('fx2', 0); assert.equal(shown('rate2', d), '10.5Hz'); w('fx2', 4); assert.equal(shown('rate2', d), '2.7Hz'); w('stop', 1); assert.equal(shown('fast', d), 'Stop'); assert.equal(shown('point', d), null); w('split', 1); assert.equal(shown('point', d), 'F4');
  writeParam(d, par('pianoId'), 0xfedcba98); assert.equal(readParam(d, par('pianoId')), 0xfedcba98); assert.equal(shown('var', d), null); writeParam(d, par('type'), 4); assert.equal(shown('var', d), 'A'); assert.equal(D.idOf(d, 'p'), 0);
  writeParam(d, par('selp'), 1); assert.equal(D.read(d, 'selpU'), 1); // both selections, as controller 3
});

test('messages: a controller where there is one, else the whole program', () => {
  const d = P.init(), ctx = { channel: 4, data: {}, deviceId: 0x7f }, set = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  const m = set('drive', 50); assert.deepEqual(m, [[0xb4, 111, 50]]); assert.equal(D.read(P.receive(m[0], P.init(), ctx), 'drive'), 50);
  for (const k of ['type', 'm', 'sample', 'pianoId', 'b11', 'b42', 'bass11', 'y1', 'live']) assert.ok(D.isEdit(set(k, 1)), k);
  assert.equal(set('b41', 5)[0][1], 19); assert.equal(set('selb', 1)[0][1], 3); assert.equal(set('b42', 5)[0][1], 19); assert.ok(D.isEdit(set('b41', 2)));
  const all = P.sendAll.build(d, ctx); assert.deepEqual(all[0], [0xb4, 48, 0]); assert.equal(all[1].length, 179); assert.ok(all[1].slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.fromSyx([all[1]]), d); assert.deepEqual(P.receive(all[1], P.init(), ctx), d);
  assert.equal(P.receive([0xb7, 111, 9], d, ctx), null); assert.equal(D.encodeStored(9, d).length, 181); assert.deepEqual(D.decode(D.encodeStored(9, d)), d);
});

test('reading, storing and playing through the simulator; empty places; the banks the messages do not reach', async () => {
  const u = open(), d = P.init(); D.write(d, 'drive', 77);
  u.api.send(P.slots.store(2, 27, u.ctx, D.withName(d, 'Mine 1'))); assert.equal(await P.slots.fetchName(u.api, 2, 27), 'Mine 1'); assert.equal(D.read(await P.slots.fetch(u.api, 2, 27), 'drive'), 77);
  u.api.send(P.slots.recall(2, 27, u.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine 1');
  assert.equal(await P.slots.fetchName(u.api, 3, 0), 'Soft Strings 26'); assert.equal(u.sim.state.selected, 128); assert.equal(P.slots.slotLabel(3, 0), '3:29');
  assert.equal(await P.slots.fetchName(u.api, 8, 49), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 8, 49), /8:50 is empty/); assert.deepEqual(P.slots.banks.map(([b]) => P.slots.writable(b)), [true, true, true, false, false, false, false, false, false]);
  assert.equal(P.slots.banks.reduce((n, [b]) => n + P.slots.count(b), 0), 400); assert.equal(P.slots.scanNote(0), null); assert.match(P.slots.scanNote(5), /lost/);
  const dead = { ctx: u.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = def.fullDump.flatMap((st) => { const b = st.bytes(u.ctx); return (Array.isArray(b[0]) ? b : [b]).flatMap((m) => u.sim.handle(m) || []).filter(st.accept); });
  assert.equal(def.fullDump.length, 401); assert.equal(def.fullDump.filter((s) => s.optional).length, 272); assert.equal(msgs.length, 1 + 200);
  const items = def.libraryItems(msgs); assert.equal(items.length, 201); assert.equal(items[8].label, 'Program 1:08'); assert.match(def.sendQuestion(msgs).text, /128 programs/); assert.equal(def.sendQuestion(msgs.slice(0, 1)), null);
  const bad = Array.from(msgs[1]); bad[40] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.describe(msgs[108]), 'Nord Electro 5 program 3:08'); assert.equal(def.recognise([0xf0, 0x33, 0x7f, 0x10, 8, 1, 2, 0, 4, 0xf7]), false);
});

test('translators: exact within the family, close through the shared model', () => {
  const u = open();
  for (const n of D.range(8)) { u.api.send([0xc0, n]); const d = u.sim.state.edit, c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, P.init()).data, d); }
  const o = P.init(); D.write(o, 'lower', 0); [8, 0, 7, 3, 0, 0, 0, 0, 4].forEach((v, n) => D.write(o, `b${n + 1}1`, v)); D.write(o, 'delOn', 1); D.write(o, 'tempo', 30); D.write(o, 'feedback', 2); D.write(o, 'verbOn', 1); D.write(o, 'verb', 3);
  const c = P.toCommon(o); delete c.extra; const b = P.fromCommon(c, P.init()).data; for (const k of ['lower', ...D.range(9).map((n) => `b${n + 1}1`), 'tempo', 'feedback', 'delOn', 'verb']) assert.equal(D.read(b, k), D.read(o, k), k);
  const s = P.init(); D.write(s, 'lower', 2); D.write(s, 'sample', 12); D.write(s, 'attack', 33); D.write(s, 'release', 99); D.write(s, 'dynamics', 2); const sc = P.toCommon(s); delete sc.extra; const sb = P.fromCommon(sc, P.init()).data; for (const k of ['lower', 'sample', 'attack', 'release', 'dynamics']) assert.equal(D.read(sb, k), D.read(s, k), k);
  const pc = P.fromCommon({ model: 1, kind: 'patch', name: 'Rhodes', osc: [{ wave: 'rom:Rhodes Mk1' }], effects: { chorus: { type: 'chorus', level: 0.5, rate: 0.3 } } }, P.init()).data; assert.equal(D.read(pc, 'lower'), 1); assert.equal(D.read(pc, 'type'), 2); assert.equal(D.read(pc, 'fx2'), 3); assert.equal(P.category(pc), 'el-piano');
});
