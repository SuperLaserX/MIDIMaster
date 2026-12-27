// Eventide H7600, H8000, Orville: messages, the program text with its controls, the setup menus, storing, demo mode, translator.
// The units' own software in an emulator checks the same: tests/eventide-rack-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import h7600 from '../js/devices/defs/eventide-h7600.js';
import h8000 from '../js/devices/defs/eventide-h8000.js';
import orville from '../js/devices/defs/eventide-orville.js';
import * as R from '../js/devices/defs/eventide-rack-def.js';
import { STARTS } from '../js/devices/defs/eventide-rack-start.js';

const DEFS = [['h7600', h7600], ['h8000', h8000], ['orville', orville]];
const ctx = (data = {}) => ({ deviceId: 1, channel: 0, data, names: {} });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const m = (c, t) => R.msg(1, c, t);
const says = (b) => R.textOf(b).trim();

test('Eventide rack: messages, and their text', () => {
  assert.deepEqual([...m(0x2d, '100 1')], [0xf0, 0x1c, 0x70, 1, 0x2d, 0x31, 0x30, 0x30, 0x20, 0x31, 0, 0xf7]);
  assert.deepEqual([...m(0x0b, '')], [0xf0, 0x1c, 0x70, 1, 0x0b, 0xf7]);
  assert.equal(R.textOf([0xf0, 0x1c, 0x70, 1, 0x28, 1, 2, 0xf7]), null);
  const list = [2, 5, 2, 65, 66, 0, 9, 1, 67, 0].flatMap((v) => [v >> 4, v & 15]); assert.deepEqual([...R.listOf([0xf0, 0x1c, 0x70, 1, 0x28, ...list, 0xf7], 1)], [[5, 'AB'], [9, 'C']]);
});

test('Eventide rack: every value of every control is kept, has a text, and sends one message for that control', () => {
  for (const [, def] of DEFS) {
    const { program, setup } = def._test; const cases = [...Object.values(STARTS).map((s) => [program, R.programData(s.text, 1)]), [setup, setup.init()]];
    for (const [obj, start] of cases) {
      let shown = 0;
      for (const p of obj.params) {
        const w = view(p, start); if (w.hidden) continue; shown++; assert.ok(w.label && w.label.length < 60, w.label);
        for (const v of w.options ? w.options.map(([x]) => x) : [w.min, w.max, Math.round((w.min + w.max) / 2), readParam(start, p)]) {
          const d = start.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${w.label} ${v}`);
          const t = String(formatParam(view(p, d), v)); assert.ok(t.trim() && !/undefined|NaN/.test(t), `${p.key} ${t}`);
          const b = obj.sendParam(p, v, d, ctx()); if (w.readOnly) { assert.equal(b, null); continue; }
          assert.match(says(b), obj === program ? /^8\w{6} -?[\d.]+$/ : /^(100[13]|4009)\w{4} -?[\d.]+$/); assert.equal(def.skipOnSend(b), null);
        }
      }
      assert.ok(shown > (obj === setup ? 100 : 0));
    }
    assert.deepEqual(setup.params.filter((p) => view(p, setup.init()).readOnly).length, 3); // MIDI, system exclusive, device ID
  }
});

test('Eventide rack: a program there and back, its name, its values in the text', () => {
  for (const [, def] of DEFS) for (const s of Object.values(STARTS)) {
    const { program: P } = def._test, d = R.programData(s.text); assert.equal(R.programTextOf(d), s.text);
    P.setName(d, 'A test "of" 1 long name for it'); assert.equal(P.name(d), 'A test of 1 long na');
    for (const p of P.params) { const w = view(p, d); if (!w.hidden) writeParam(d, p, w.options ? w.options.at(-1)[0] : w.max); }
    const [b] = P.sendAll.build(d, ctx()), back = P.fromSyx([b]); assert.equal(P.name(back), P.name(d)); assert.equal(R.programTextOf(back), R.programTextOf(d));
    P.params.forEach((p) => { const w = view(p, d); if (!w.hidden) assert.equal(readParam(back, p), readParam(d, p), w.label); });
    assert.ok(def.recognise(b)); assert.equal(def.libraryItems([b])[0].name, P.name(d)); assert.match(def.describe(b), /program "A test/);
    const bad = Uint8Array.from(b); bad[2] = 0x60; assert.ok(!def.recognise(bad)); assert.ok(!def.recognise(b.slice(0, 40)));
    const c = P.toCommon(d); assert.deepEqual(R.programTextOf(P.fromCommon(c).data), R.programTextOf(d));
  }
});

test('Eventide rack: only programs and safe settings pass; delete, clear, format and dumps are held back', () => {
  for (const [, def] of DEFS) {
    for (const b of [m(0x0a, STARTS.delay.text), m(0x2d, '10010012 1'), m(0x0b, ''), m(0x2b, '10010000')]) assert.equal(def.skipOnSend(b), null);
    for (const b of [m(0x2d, '10010023 1'), m(0x2d, '1001002a 1'), m(0x2d, '10010403 1'), m(0x2d, '10020040 1'), m(0x2d, '40050120 1'), m(0x02, '1'), m(0x03, '1'), m(0x10, ''), m(0x13, '')]) assert.ok(def.skipOnSend(b), says(b));
    assert.equal(def.skipOnSend([0xf0, 0x41, 0, 0xf7]), null);
    for (const b of def._test.setup.sendAll.build(def._test.setup.init(), ctx())) { assert.equal(def.skipOnSend(b), null); assert.ok(!/^(10010014|10010017|10010018) /.test(says(b))); }
  }
});

test('Eventide rack: the setup there and back', () => {
  for (const [, def] of DEFS) {
    const S = def._test.setup, d = S.init(); for (const p of S.params) { const w = view(p, d); if (!w.hidden && !w.readOnly) writeParam(d, p, w.options ? w.options.at(-1)[0] : w.max); }
    const msgs = S.sendAll.build(d, ctx()), back = S.fromSyx(msgs);
    for (const p of S.params) { const w = view(p, d); if (!w.hidden) assert.equal(readParam(back, p), readParam(d, p), w.label); }
  }
});

test('Eventide rack: storing names the place; the Orville takes only free numbers it has read', () => {
  const d = R.programData(STARTS.delay.text), S = h7600._test.program.slots;
  assert.deepEqual(S.store(2, 5, ctx(), d).slice(1).map(says), ['40050201 0', '40050007 204', '40050001 1']); assert.match(S.storeQuestion(2, 5, ctx()), /205/); assert.deepEqual(S.store(0, 0, ctx(), d), []);
  assert.deepEqual([says(S.recall(2, 5, ctx()))], ['A 205']);
  const O = orville._test, c = ctx({ program: d }); assert.deepEqual(O.program.slots.store(3, 4, c, d), []); assert.match(O.program.slots.storeQuestion(3, 4, c), /Nothing/);
});

/** The unit of the demo mode behind the calls of an object. */
function rig(def) {
  const sim = def.simulate(), on = new Set(), sent = [];
  const g = { objectData: {}, def, ctx: null, transport: { on: (_, f) => (on.add(f), () => on.delete(f)) }, client: { send: async (b) => { sent.push(b); for (const r of sim.handle(b)) for (const f of [...on]) f(r); } } }; g.ctx = ctx(g.objectData);
  return { sim, g, sent, api: { g, get ctx() { return g.ctx; } } };
}
test('Eventide rack: demo mode reads, edits, loads, stores and names programs', async () => {
  for (const [key, def] of DEFS) {
    const { sim, g, api } = rig(def), { program: P } = def._test, run = async (l) => { for (const b of l) await g.client.send(b); };
    const d = await P.fetch(api); g.objectData.program = d; assert.equal(P.name(d), R.programData(Object.values(STARTS)[1].text) && P.name(R.programData(Object.values(STARTS)[1].text)));
    const p = P.params.find((q) => !view(q, d).hidden), w = view(p, d); writeParam(d, p, w.max); await run([P.sendParam(p, w.max, d, g.ctx)]); assert.equal(R.programTextOf(await P.fetch(api)), R.programTextOf(d));
    const names = new Map(); if (P.slots.scanBank) await P.slots.scanBank(api, 0, (i, n) => names.set(i, n)); else for (const i of [10, 11, 20]) names.set(i, await P.slots.fetchName(api, 0, i)); assert.ok(names.get(10)); assert.equal(names.get(20), '');
    P.setName(d, 'Mine'); const at = key === 'orville' ? 20 : 11; await run(P.slots.store(0, at, g.ctx, d)); assert.equal(await P.slots.stored(api, 0, at, d), true); if (key === 'orville') assert.deepEqual(P.slots.store(0, 10, g.ctx, d), []);
    const other = await P.slots.fetch(api, 0, 13); assert.equal(P.name(other), P.name(R.programData(sim.state.memory.get(13)))); await P.slots.play(api, 0, at); assert.equal(P.name(await P.fetch(api)), 'Mine');
    assert.equal(def._test.setup.params.length, 260); const s = await def._test.setup.fetch(api); assert.deepEqual(s, def._test.setup.init());
    for (const b of [[0xf0, 0x1c, 0x60, 1, 0x0b, 0xf7], [0xf0, 0x1c, 0x70, 2, 0x0b, 0xf7]]) assert.deepEqual(sim.handle(b), []);
    const step = def.fullDump[0], got = sim.handle(step.bytes(ctx())); assert.ok(step.accept(got[0])); def.fullDump.slice(1).forEach((x) => assert.ok(x.accept(sim.handle(x.bytes(ctx()))[0])));
  }
});

test('Eventide rack: other effects become a start program with their values', () => {
  const P = h7600._test.program, c = (effects) => P.fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects });
  const hall = c({ reverb: { type: 'HALL', level: 0.4, seconds: 3, preDelayMs: 20 } }); assert.equal(P.name(hall.data), 'From afar'); const r = P.toCommon(hall.data).effects.reverb; assert.ok(Math.abs(r.seconds - 3) < 0.2 && Math.abs(r.level - 0.4) < 0.02, JSON.stringify(r));
  const echo = P.toCommon(c({ delay: { type: 'DELAY', level: 0.3, ms: 400, feedback: 0.5 } }).data).effects.delay; assert.ok(Math.abs(echo.ms - 400) < 2 && Math.abs(echo.feedback - 0.5) < 0.02, JSON.stringify(echo));
  assert.equal(P.toCommon(c({ modulation: { type: 'PITCH SHIFTER', level: 1 } }).data).effects.modulation.type, 'PITCH SHIFT'); assert.ok(c({}).report.dropped.length);
  const o = orville._test.program.fromCommon(P.toCommon(hall.data)); assert.equal(R.programTextOf(o.data), R.programTextOf(hall.data)); assert.ok(o.report.approximated.length);
});

test('Eventide rack: the MIDI map, read, changed, stored, put back and chosen in demo mode; the Orville has none', async () => {
  const { placesOf, plainName, programAt } = await import('../js/devices/defs/eventide-rack-map.js'); assert.equal(orville._test.map, null); assert.equal(orville.objects.length, 2);
  assert.equal(plainName('Enhancer \x0322\x7fE\x01RRDES'), 'Enhancer'); assert.equal(plainName('Group2 RUS (MIDI map)'), 'Group2'); assert.deepEqual(programAt("40050211 9 '213 A 1'"), { index: 9, program: 213, name: 'A 1' }); for (const t of ['<empty>', '<none>']) assert.equal(programAt(`40050211 0 ${t} `).program, 0);
  for (const def of [h7600, h8000]) {
    const M = def._test.map, { g, api } = rig(def), run = async (l) => { for (const b of l) { assert.equal(def.skipOnSend(b), null); await g.client.send(b); } }, said = []; let pick = '1';
    const ma = { ...api, get data() { return g.objectData.map; }, setData: (d) => { g.objectData.map = d; }, confirm: async () => true, form: async (t, f) => { said.push(f[0].options.map((o) => o.label).join()); return { v: pick }; }, toast() {} };
    const factory = await M.slots.fetch(ma, 0, 0); g.objectData.map = factory; assert.deepEqual(placesOf(factory).slice(0, 6), [10, 11, 12, 13, 14, 0]); assert.equal(M.sendParam(M.params[0], 11, factory, g.ctx), null); assert.deepEqual(M.sendAll.build(factory, g.ctx), []); assert.ok(view(M.params[0], factory).readOnly);
    assert.equal(await M.slots.fetchName(ma, 0, 1), 'Group2'); assert.equal(await M.slots.fetchName(ma, 0, 10), 'Group11 (card)'); assert.deepEqual(M.slots.store(0, 0, g.ctx, factory), []); assert.match(M.slots.storeQuestion(0, 0, g.ctx), /Nothing will be sent/);
    { const once = M.slots.fetch(ma, 0, 1); await Promise.resolve(); M.sendParam(M.params[0], 0, M.init(), g.ctx); assert.ok((await once).length > 258); } // a change while it reads: read again
    const d = await M.slots.fetch(ma, 0, 1); g.objectData.map = d; writeParam(d, M.params[127], 13); const m127 = M.sendParam(M.params[127], 13, d, g.ctx); assert.deepEqual(m127.map(says), ['40050132 1', '40050212 127', '40050211 0', '40050211 4']); await run(m127);
    assert.equal(formatParam(view(M.params[127], d), 13).startsWith('13 '), true); assert.deepEqual(placesOf(await M.slots.fetch(ma, 0, 1)), placesOf(d));
    await run(M.slots.store(0, 4, g.ctx, d)); assert.equal(await M.slots.stored(ma, 0, 4, d), true); assert.equal(await M.slots.stored(ma, 0, 5, d), false);
    pick = '3'; await M._test.use(ma); assert.equal(said[0], 'none: the number itself,Factory,Group2,Group5'); assert.match(String.fromCharCode(...g.objectData.map.subarray(258)), /"used":"Group5"/);
    assert.equal(await M._test.putBack(ma), true); assert.ok(placesOf(await M.slots.fetch(ma, 0, 1)).every((v) => !v));
    const msgs = []; let part = null; for (const b of M.toSyx(d, g.ctx)) { if (b === 0xf0) part = []; part.push(b); if (b === 0xf7) msgs.push(Uint8Array.from(part)); } const back = M.fromSyx(msgs); assert.deepEqual(placesOf(back), placesOf(d)); assert.equal(back[0], 1);
    writeParam(d, M.params[0], 999); assert.equal(M.sendParam(M.params[0], 999, d, g.ctx), null); assert.deepEqual(M.sendAll.build(d, g.ctx), []); // a program that the unit does not have
  }
});
