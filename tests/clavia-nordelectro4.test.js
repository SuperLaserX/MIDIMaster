// Nord Electro 4: what differs from the Electro 3 HP (tests/clavia-nordelectro3.test.js): controls, messages, simulator, files,
// translators. The unit's own OS is run in tests/clavia-nordelectro4-emu.test.js and tests/clavia-nordelectro4panels-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import e4 from '../js/devices/defs/clavia-nordelectro4.js';
import hp from '../js/devices/defs/clavia-nordelectro3hp.js';
import * as D from '../js/devices/defs/clavia-nordelectro3-data.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P] = e4.objects, F = D.fieldsOf('e4'), ctx = { channel: 0, data: {} };
const par = (k) => P.params.find((p) => p.key === k);
const shown = (k, d) => { const p0 = par(k), p = { ...p0, ...(p0.dynamic?.(d) || {}) }; return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };

test('every value has a control; the ID and the pick-up take several fields', () => {
  assert.deepEqual(P.params.map((p) => p.key).concat('pickup', 'x1', 'x2', 'x3').sort(), Object.keys(F).concat('soundId').sort());
  for (const p of P.params) for (const v of [paramRange(p).min, paramRange(p).max]) { const d = P.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
  const d = P.init(); for (const v of [0, 1, 3, 4, 131071, 131072, 0x12345678, 0xffffffff]) { D.setSoundId(F, d, v); assert.equal(D.soundId(F, d), v); }
  assert.equal(D.formatOf(D.MODEL.e4), 0x67); assert.equal(P.sendAll.build(d).length, 168);
});

test('a model takes the ID away, a pick-up sets both of its fields', () => {
  const d = P.init(), w = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  w('inst', 1); w('soundId', 1234567); assert.equal(D.soundId(F, d), 1234567); w('type', 4); assert.equal(D.soundId(F, d), 0); w('soundId', 9); assert.ok(S.crcOk(w('m', 7))); assert.equal(D.soundId(F, d), 0); assert.equal(shown('m', d), '8');
  assert.ok(S.crcOk(w('clavSel', 2))); assert.equal(D.get(d, F.pickup), 2); assert.equal(shown('clavSel', d), 'DA: both, in phase'); w('type', 0); assert.equal(shown('clavSel', d), null);
  D.setSoundId(F, d, 55); const q = P.receive([0xb0, 44, 127], d, ctx); assert.equal(D.get(q, F.m), 49); assert.equal(D.soundId(F, q), 0);
});

test('messages: each organ has its own octaves; vibrato follows the preset alone', () => {
  const d = P.init(), w = (k, v) => { writeParam(d, par(k), v); return P.sendParam(par(k), v, d, ctx); };
  assert.equal(shown('octV2', d), null); assert.equal(shown('octB2', d), '0'); assert.ok(S.crcOk(w('split', 1))); w('selB', 0);
  assert.deepEqual(w('vibB1', 5), [0xb0, 84, 127]); assert.ok(S.crcOk(w('vibB2', 5))); assert.deepEqual(w('perc1', 1), [0xb0, 87, 127]); assert.deepEqual(w('octB2', 4), [0xb0, 27, 127]);
  w('organ', 2); assert.ok(S.crcOk(w('octV2', 4))); assert.equal(shown('octV2', d), '+2'); assert.equal(shown('y1', d), '0');
});

test('stored programs, files, foreign dumps, translators', async () => {
  const sim = e4.simulate(), api = { ctx, request: async (b, match, take) => { const r = (sim.handle(Array.from(b)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); } };
  const mine = D.withName(P.init(), 'Mine'); D.setSoundId(F, mine, 77); sim.handle(P.slots.store(0, 126, ctx, mine)); assert.equal(await P.slots.fetchName(api, 0, 126), 'Mine'); assert.equal(D.soundId(F, await P.slots.fetch(api, 0, 126)), 77);
  await assert.rejects(P.slots.fetch(api, 0, 125), /32\.2 is empty/);
  const msgs = e4.fullDump.flatMap((s) => (sim.handle(s.bytes(ctx)) || []).filter(s.accept)); assert.equal(msgs.length, 102); assert.equal(e4.libraryItems(msgs).length, 102);
  assert.ok(e4.recognise(msgs[1])); assert.equal(hp.recognise(msgs[1]), false); assert.equal(e4.recognise(hp.objects[0].sendAll.build(hp.objects[0].init())), false);
  assert.equal(e4.describe(sim.handle(e4.requests[0].bytes())[0]), 'Nord Electro 4 OS 1.22');
  for (let n = 0; n < 10; n++) { sim.handle([0xc0, n]); const d = sim.state.edit; assert.deepEqual(P.fromCommon(P.toCommon(d), P.init()).data, d); const c = P.toCommon(d); delete c.extra; const t = P.fromCommon(c, P.init()).data; for (const k of ['inst', ...(D.get(d, F.inst) ? ['type', 'm'] : [])]) assert.equal(D.get(t, F[k]), D.get(d, F[k]), `${n} ${k}`);
    const h = hp.objects[0].fromCommon(c, hp.objects[0].init()).data; assert.equal(D.nameOf(h), D.nameOf(d)); }
});
