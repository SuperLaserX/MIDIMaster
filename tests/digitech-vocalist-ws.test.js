// DigiTech Vocalist Workstation and Workstation EX (js/devices/defs/digitech-vocalist-ws*.js): the edit buffer, single values, reads by request,
// exact places, settings and the messages that stay out, against the simulator. The units' own OS runs in digitech-vocalist-ws-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M as WS } from '../js/devices/defs/digitech-vocalist-ws.js';
import { M as EX } from '../js/devices/defs/digitech-vocalist-ws-ex.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), par = (o, k) => o.params.find((p) => p.key === k);
function open(M, id) {
  const { def, X } = M, sim = def.simulate(), subs = new Set(), toasts = [], entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }; let panel = 0;
  const back = (m) => { X.seen('in', m); [...subs].forEach((f) => f(m)); }, send = (m) => { m = Uint8Array.from(m); sent.push(m); X.seen('out', m); return sim.handle(m) || []; };
  const transport = { sim: { ...sim, panel: (w) => { panel++; return sim.panel(w); } }, on: (e, f) => { if (e !== 'sysex') return () => {}; subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => back(m), 0) };
  const g = { transport, entry: { id, model: def.name }, client: { send: async (m) => { send(m).forEach(back); } }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, identityReply: Uint8Array.from(sim.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]) };
  const request = async (m, match, decode) => { const r = send(m).find((x) => match(x)); assert.ok(r, `an answer to ${Buffer.from(m).toString('hex')}`); X.seen('in', r); return decode(r); };
  const api = { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, request, send: (l) => (typeof l[0] === 'number' ? [l] : l).forEach((m) => send(m).forEach(back)) };
  X.same({ loaded: new Set() }); X.same(ctx); return { api, ctx, g, sim, toasts, entries, sent, send, keys: () => panel };
}

for (const [M, id, product] of [[WS, 'digitech-vocalist-ws', 0x35], [EX, 'digitech-vocalist-ws-ex', 0x36]]) {
  const { def, X, P } = M, [prog, song, settings] = def.objects, { AT, unit } = X, name = def.name || id;

  test(`${name}: the frame, the identity reply and the size of a program`, () => {
    const m = X.programMessage(3, P.initProgram()); assert.deepEqual(Array.from(m.slice(0, 7)), [0xf0, 0, 0, 0x10, 3, product, 0x42]); assert.equal(X.SIZE, 805); assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false);
    const u = open(M, id); assert.ok(def.identity(u.g.identityReply)); assert.equal((id === 'digitech-vocalist-ws' ? EX : WS).def.identity(u.g.identityReply), false);
  });

  test(`${name}: every control writes and reads its values`, () => {
    X.same({ loaded: new Set() });
    for (const o of def.objects) {
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
      for (const p of o === song ? [] : o.params) {
        if (/_from$/.test(p.key)) continue; const d = o.init(), type = /^h(\d)_(scale|chord|mode|motion|bending|trans)$/.exec(p.key); if (type) P.setHarmonyType(d, Number(type[1]), { scale: 1, chord: 2, mode: 3, motion: 2, bending: 0, trans: 3 }[type[2]]);
        const c = /^h(\d)_(n|custom)/.exec(p.key); if (c) P.setHarmonyType(d, Number(c[1]), 0); if (c?.[2] === 'n') writeParam(d, par(prog, `h${c[1]}_custom`), 1);
        const q = view(p, d, {}), vals = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [paramRange(q).min, paramRange(q).max];
        for (const v of vals) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${o.key} ${p.key} ${v}`); if (q.format) assert.ok(String(q.format(v)).length); }
      }
    }
  });

  test(`${name}: a control is one value of the edit buffer, heard at once; nothing is stored`, async () => {
    const u = open(M, id), d = await prog.fetch(u.api), was = structuredClone(u.sim.state.rec); u.sent.length = 0;
    const move = (k, v) => { const p = view(par(prog, k), d); writeParam(d, p, v); const m = prog.sendParam(p, v, d, u.ctx); u.api.send(m); return m; };
    assert.equal(move('rev_room', 5).length, 1); assert.deepEqual(Array.from(u.sent[0]), [0xf0, 0, 0, 0x10, 0, product, 0x60, 2, 1, 2, 0, 0, 5, 0xf7]);
    assert.ok(move('wet_harm', 73).length); move('h2_type', 1); move('h2_scale', 3); move('h2_v1', 33); move('h2_type', 3); move('h2_trans', -3); assert.equal(u.sent.at(-1)[6], 0x60); assert.equal(u.sent.at(-2)[6], 0x5c); // what a harmony is goes with the whole buffer
    move('h5_type', 0); move('h5_custom', 1); // new custom notes sound after a store
    M.own.notes.set(3, Array.from(d.slice(AT.custom[5], AT.custom[5] + 36))); assert.equal(move('h5_bending', 2)[6], 0x5c); // notes the unit has: the whole buffer
    writeParam(d, par(prog, 'h5_custom'), 0); u.api.send([prog.sendAll.build(d, u.ctx)]);
    const e = X.clean(M.fromEdit(u.sim.state.edit, new Map())); for (const k of ['rev_room', 'wet_harm', 'h2_type', 'h2_trans']) assert.equal(readParam(e, par(prog, k)), readParam(d, par(prog, k)), k);
    assert.deepEqual(u.sim.state.rec, was); assert.equal(prog.sendAll.memory, false);
    prog.nameField[0].set(d, 'Mine'); u.api.send([prog.nameField[0].send(d, u.ctx)]); assert.equal(prog.name(await prog.fetch(u.api)), 'Mine');
  });

  test(`${name}: names and user programs come by request; the factory programs once from the Dump page`, async () => {
    const u = open(M, id), names = []; await prog.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 50); assert.equal(u.keys(), 0);
    assert.ok(prog.name(await prog.slots.fetch(u.api, 1, 4))); assert.equal(u.keys(), 0);
    assert.ok(await M.needPrograms(u.api)); assert.equal(u.keys(), 1); assert.ok(X.known()); const all = structuredClone(unit.records);
    X.same({ loaded: new Set() }); X.same(u.ctx); assert.equal(X.known(), false); assert.ok(await M.needPrograms(u.api)); assert.equal(u.keys(), 1); assert.deepEqual(unit.records, all);
  });

  test(`${name}: a store writes exact places, with the program's own reverb`, async () => {
    const u = open(M, id); await M.needPrograms(u.api); const d = P.initProgram('Mine'); writeParam(d, par(prog, 'rev_on'), 1); writeParam(d, par(prog, 'rev_room'), 3); writeParam(d, par(prog, 'wet_lead'), 41); const before = structuredClone(u.sim.state.rec), msgs = prog.slots.store(0, 7, u.ctx, d);
    assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.entries.length, 1); for (const m of msgs) { assert.equal(def.skipOnSend(m), null); u.send(m); }
    const n = u.sim.state.rec.name[57]; assert.equal(n[0], 1); assert.deepEqual(n.slice(18), [57, 57]); // 0 in front would leave the last reverb on
    assert.deepEqual(X.compose(57), X.clean(Uint8Array.from(d))); u.sim.state.rec.name.forEach((r, i) => { if (i !== 57) assert.deepEqual(r, before.name[i]); });
    await M.putBack.run(u.api); assert.deepEqual(u.sim.state.rec, before);
    const [m] = [X.programMessage(0, d)]; assert.equal(X.parse(m).data[AT.name], 1); assert.deepEqual(prog.fromSyx([m]), X.clean(Uint8Array.from(d)));
  });

  test(`${name}: settings are single values; bypass and none need the whole map`, async () => {
    const u = open(M, id), d = await settings.fetch(u.api), run = settings.actions[0].run; u.api.data = Uint8Array.from(d); u.sent.length = 0; await run(u.api); assert.equal(u.sent.length, 0);
    writeParam(u.api.data, par(settings, 'map3'), 61); await run(u.api); assert.deepEqual(u.sent.map((m) => m[6]), [0x60, 0x60]); assert.equal(u.sim.state.settings[X.SET.programs + 3], 61); u.sent.length = 0;
    u.api.data[X.SET.programs + 4] = 255; await run(u.api); assert.deepEqual(u.sent.map((m) => m[6]), [0x46]); assert.equal(u.sim.state.settings[X.SET.programs + 4], 255); assert.equal(u.sim.state.settings[X.SET.programs + 3], 61); u.sent.length = 0;
    writeParam(u.api.data, par(settings, 'tuning'), -7); await run(u.api); assert.equal(u.sent.length, 1); assert.equal(u.sim.state.settings[48], 249); const now = await settings.fetch(u.api); now.forEach((v, i) => { if (![24, 25, 26, 31, 32, 33, 35, 36, 37].includes(i)) assert.equal(v, u.api.data[i], `byte ${i}`); }); // these name the place of a map on the unit's page
  });

  test(`${name}: messages that stop the unit or write past a table stay out`, () => {
    X.same({ loaded: new Set() }); const no = (m) => assert.ok(def.skipOnSend(Uint8Array.from(m)), Buffer.from(m).toString('hex')); const ask = (kind) => X.msg(0, 0x5b, [kind, 0, 0x20, 0, 0, 16]);
    assert.equal(def.skipOnSend(ask(0)), null); no(ask(1)); no(ask(2)); no([0xf0, 0, 0, 0x10, 0, product, 0x5f, 1, 0xf7]); no(X.msg(0, 0x5c, new Array(100).fill(0))); no([0xf0, 0, 0, 0x10, 0, product, 0x60, 1, 0xf7]);
    no(X.msg(0, 0x41, [1, 0x1f, 0, 0, X.TYPES.reverb.factory + 10, 0, 1, ...range(X.TYPES.reverb.factory + 10).flatMap(() => [1, 0]), 16, ...new Array(16).fill(0)]));
  });
}

test('a scale of 6 or 8 notes has its own voicings, and another scale keeps octave and steps', () => {
  const { X, P, def } = EX, prog = def.objects[0], d = P.initProgram(), at = X.AT.harmony[0], v = () => Array.from(d.slice(at + 21, at + 25)); P.setHarmonyType(d, 0, 1); d.set([1, 15, 16, 29], at + 21);
  const set = (s) => writeParam(d, par(prog, 'h0_scale'), s), list = () => view(par(prog, 'h0_v1'), d).options; assert.equal(list().length, 29); assert.equal(list()[14][1], 'Unison');
  set(3); assert.deepEqual(v(), [1, 17, 18, 33]); assert.equal(list().length, 33); assert.equal(list()[16][1], 'Unison'); assert.equal(list()[8][1], '-1 oct'); assert.equal(list()[26][1], '+1 oct 2 steps');
  set(2); assert.deepEqual(v(), [1, 13, 14, 25]); assert.equal(list().length, 25); assert.equal(list()[12][1], 'Unison'); set(0); assert.deepEqual(v(), [1, 15, 16, 29]);
});

test('translator: exact for its own programs, and the reverb goes along', () => {
  const { X, P } = EX, d = P.initProgram('T'); d[X.AT.reverb + 11] = 1; d[X.AT.reverb + 12] = 4; const c = EX.toCommon(d); assert.ok(c.effects.reverb); assert.deepEqual(EX.fromCommon(c, P.initProgram()).data, d);
});
