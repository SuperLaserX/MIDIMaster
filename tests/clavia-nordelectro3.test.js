// Nord Electro 3 and 3 HP: controls, messages, reads through the simulator, files, translators. The units' own OSes are run
// in tests/clavia-nordelectro3-emu.test.js and tests/clavia-nordelectro3hp-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import e3 from '../js/devices/defs/clavia-nordelectro3.js';
import hp from '../js/devices/defs/clavia-nordelectro3hp.js';
import * as D from '../js/devices/defs/clavia-nordelectro3-data.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { eqHz } from '../js/devices/defs/clavia-nordelectro3-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const P = hp.objects[0], F = D.fieldsOf(true), ctx = { channel: 4, data: {} };
const par = (k, o = P) => o.params.find((p) => p.key === k);
const shown = (k, d, o = P) => { const p0 = par(k, o), p = { ...p0, ...(p0.dynamic?.(d) || {}) }; return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
function open(def = hp) {
  const sim = def.simulate(), c = { channel: 0, data: {} };
  const api = { ctx: c, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) sim.handle(Array.from(m)); },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); } };
  return { sim, api };
}

test('every value of a program has a control', () => {
  for (const def of [e3, hp]) {
    const o = def.objects[0], f = D.fieldsOf(def === hp), keys = o.params.map((p) => p.key);
    assert.deepEqual([...keys].sort(), Object.keys(f).sort());
    for (const p0 of o.params) for (const v of [paramRange(p0).min, paramRange(p0).max]) { const d = o.init(); writeParam(d, p0, v); assert.equal(readParam(d, p0), v, p0.key); }
    const groups = new Set(o.layout.map((l) => l.group)); for (const p of o.params) assert.ok(groups.has(p.group), p.group);
  }
});

test('shown values, and only what the chosen instrument has', () => {
  const d = P.init(), w = (k, v) => writeParam(d, par(k), v);
  assert.equal(shown('inst', d), 'Organ'); assert.equal(shown('point', d), 'C4'); assert.equal(shown('b12', d), '8'); assert.equal(shown('v12', d), null); assert.equal(shown('vibB2', d), 'V1'); assert.equal(shown('selF', d), null);
  w('organ', 1); assert.equal(shown('b12', d), null); assert.equal(shown('f12', d), 'On'); assert.equal(shown('vibF2', d), 'Light, slow'); assert.equal(shown('perc2', d), null); assert.equal(shown('selF', d), '2 / Upper'); w('organ', 2); assert.equal(shown('v82', d), '8'); assert.equal(shown('vibVOn1', d), 'Off');
  assert.equal(shown('bass', d), '0.0 dB'); w('mid', 0); assert.equal(shown('mid', d), '-15.0 dB'); w('mid', 127); assert.equal(shown('mid', d), '+14.8 dB'); w('freq', 0); assert.equal(shown('freq', d), '200 Hz'); w('freq', 127); assert.equal(shown('freq', d), '8.00 kHz'); assert.equal(Math.round(eqHz(64)), 1000);
  assert.equal(shown('eqOnO', d), 'Off'); assert.equal(shown('eqOnP', d), null); w('inst', 1); assert.equal(shown('eqOnO', d), null);
  assert.equal(shown('m0', d), '1'); assert.equal(shown('m5', d), null); assert.equal(shown('pickup', d), null); w('type', 4); assert.equal(shown('pickup', d), 'CA: neck'); w('type', 5); assert.equal(shown('attack', d), 'Normal'); assert.equal(shown('octPiano', d), null); assert.equal(shown('octSamp', d), '0');
  assert.equal(shown('verb', d), 'Room'); assert.equal(shown('time', d), null); w('delay', 1); assert.equal(shown('verb', d), '1'); assert.equal(shown('time', d), '0');
  assert.equal(shown('acoustics', d), 'Off'); assert.equal(par('acoustics', e3.objects[0]), undefined);
});

test('messages: a controller where there is one, else the whole program', () => {
  const d = P.init(), set = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  assert.deepEqual(set('gain', 50), [0xb4, 7, 50]); assert.deepEqual(set('b32', 5), [0xb4, 18, 80]); assert.deepEqual(set('b31', 5), [0xb4, 72, 80]); assert.deepEqual(set('fx1', 8), [0xb4, 60, 127]); assert.deepEqual(set('fx1OnO', 1), [0xb4, 69, 127]);
  assert.deepEqual(set('perc2', 1), [0xb4, 87, 127]); assert.ok(S.crcOk(set('perc1', 1))); assert.deepEqual(set('selB', 0), [0xb4, 3, 0]); assert.deepEqual(set('perc1', 1), [0xb4, 87, 127]); assert.deepEqual(set('vibB1', 5), [0xb4, 84, 127]); assert.deepEqual(set('vibBOn1', 1), [0xb4, 107, 127]);
  assert.ok(S.crcOk(set('split', 1))); assert.ok(S.crcOk(set('vibB1', 2))); assert.deepEqual(set('vibB2', 2), [0xb4, 84, 51]); assert.ok(S.crcOk(set('point', 40)));
  assert.deepEqual(set('inst', 1), [0xb4, 13, 127]); assert.ok(S.crcOk(set('b32', 1))); assert.deepEqual(set('m0', 49), [0xb4, 44, 127]); assert.deepEqual(set('type', 5), [0xb4, 12, 127]); assert.deepEqual(set('octSamp', 4), [0xb4, 29, 127]); assert.deepEqual(set('verbOnP', 1), [0xb4, 97, 127]);
  const all = P.sendAll.build(D.withName(d, 'Été 1')); assert.equal(all.length, 168); assert.equal(all[9], 0x0e); assert.ok(all.slice(1, -1).every((x) => x < 128)); const back = P.fromSyx([all]); assert.equal(D.nameOf(back), 'Ete 1'); for (const f of Object.values(F)) assert.equal(D.get(back, f), D.get(d, f), f.id);
  assert.equal(D.get(P.receive([0xb4, 7, 9], d, ctx), F.gain), 9); assert.equal(P.receive([0xb3, 7, 9], d, ctx), null); assert.equal(P.receive([0xb4, 1, 9], d, ctx), null);
  for (const f of Object.values(F)) for (let v = 0; v <= f.max; v++) assert.equal(D.fromCc(f, D.toCc(f, v)), v, `${f.id} ${v}`);
});

test('reading, storing and playing through the simulator; empty places', async () => {
  const u = open(), d = D.withName(P.init(), 'Mine'); writeParam(d, par('gain'), 33);
  u.api.send(P.slots.store(0, 120, {}, d)); assert.equal(await P.slots.fetchName(u.api, 0, 120), 'Mine'); assert.equal(D.get(await P.slots.fetch(u.api, 0, 120), F.gain), 33);
  assert.equal(await P.slots.fetchName(u.api, 0, 121), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 0, 121), /31\.2 is empty/);
  u.api.send(P.slots.recall(0, 120, u.api.ctx)); assert.equal(D.nameOf(u.sim.state.edit), 'Mine');
  assert.deepEqual([0, 5, 127].map((n) => P.slots.slotLabel(0, n)), ['1.1', '2.2', '32.4']); assert.deepEqual([0, 5, 127].map((n) => e3.objects[0].slots.slotLabel(0, n)), ['1.A', '3.B', '64.B']);
  const dead = { ctx: u.api.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = hp.fullDump.flatMap((st) => (u.sim.handle(st.bytes(ctx)) || []).filter(st.accept));
  assert.equal(msgs.length, 101); const items = hp.libraryItems(msgs); assert.equal(items.length, 101); assert.equal(items[1].label, 'Program 1.1'); assert.match(hp.sendQuestion(msgs).text, /100 programs/); assert.equal(hp.sendQuestion(msgs.slice(0, 1)), null);
  const bad = Array.from(msgs[1]); bad[60] ^= 1; assert.equal(hp.recognise(bad), false); assert.equal(e3.recognise(msgs[1]), false); assert.equal(hp.describe(msgs[6]), 'Nord Electro 3 HP program 2.2');
  assert.equal(hp.describe(u.sim.handle(hp.requests[0].bytes())[0]), 'Nord Electro 3 HP OS 3.16'); assert.ok(hp.isRequest(hp.requests[0].bytes())); assert.equal(hp.isRequest(msgs[0]), false);
});

test('translators: exact within the model, close through the shared model', () => {
  const u = open();
  for (let n = 0; n < 10; n++) { u.api.send([0xc0, n]); const d = u.sim.state.edit, c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, P.init()).data, d); assert.ok(typeof P.category(d) === 'string');
    delete c.extra; const t = P.fromCommon(c, P.init()).data; assert.equal(D.get(t, F.inst), D.get(d, F.inst)); if (D.get(d, F.inst)) { assert.equal(D.get(t, F.type), D.get(d, F.type)); const m = F[`m${D.get(d, F.type)}`]; assert.equal(D.get(t, m), D.get(d, m)); } for (const k of ['amp', 'wet', 'verb']) if (D.get(d, F[`${k === 'wet' ? 'verb' : k}OnO`]) && !D.get(d, F.inst)) assert.equal(D.get(t, F[k]), D.get(d, F[k]), k); }
  const o = P.init(); [8, 0, 8, 3, 0, 0, 0, 0, 4].forEach((v, n) => D.set(o, F[`b${n + 1}2`], v)); const oc = P.toCommon(o); delete oc.extra; const ob = P.fromCommon(oc, P.init()).data; for (let n = 1; n < 10; n++) assert.equal(D.get(ob, F[`b${n}2`]), D.get(o, F[`b${n}2`]));
  const pc = P.fromCommon({ model: 1, kind: 'patch', name: 'Rhodes', osc: [{ wave: 'rom:Rhodes Mk1' }], effects: { chorus: { type: 'chorus', level: 0.5, rate: 0.3 }, delay: { type: 'delay', level: 0.4, feedback: 0.5 } } }, P.init()).data;
  assert.equal(shown('type', pc), 'E Piano 1'); assert.equal(shown('fx2', pc), 'Chorus 2'); assert.equal(shown('delay', pc), 'Delay'); assert.equal(P.category(pc), 'el-piano'); assert.equal(D.nameOf(pc), 'Rhodes');
});
