// DigiTech Studio Quad and Studio 400 (js/devices/defs/digitech-studio-*.js): the program record, the messages, the editor's
// pages, live changes, settings and translators, against the simulator. The check against each unit's own OS:
// digitech-studio-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { M as Q } from '../js/devices/defs/digitech-studioquad.js';
import { M as S } from '../js/devices/defs/digitech-studio400.js';
import { MOD, LINKS, SIZE, AT } from '../js/devices/defs/digitech-studio-program.js';

/** An api on the simulator, as the app calls an object's functions. */
function apiOf(M, ctx = { channel: 0, loaded: new Set(), data: {} }) {
  const sim = M.def.simulate(), sent = [], put = (m) => { sent.push(Array.from(m)); return sim.handle(m) || []; };
  const client = { send: async (m) => { put(m); }, request: async (m, { match }) => { const r = put(m).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return r; } };
  return { sim, sent, ctx, g: { client }, send: (l) => l.forEach(put), toast() {}, confirm: async () => true };
}

for (const [name, M, structures, id] of [['Studio Quad', Q, 12, 0x46], ['Studio 400', S, 23, 0x47]]) {
  const { P, def, N } = M, [prog, sett] = def.objects;
  const par = (key) => M.programParams.find((p) => p.key === key), view = (p, d, ctx = {}) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
  const cards = (d) => M.programParams.filter((p) => !view(p, d).hidden);
  const change = (d, key, v, ctx) => { const p = view(par(key), d); writeParam(d, p, v, ctx); return prog.sendParam(p, v, d, ctx); };

  test(`${name}: every structure and algorithm makes a program that packs, unpacks and shows a card for each value`, () => {
    assert.equal(P.STRUCT.length, structures); assert.equal(new Set(P.STRUCT.map((s) => s.name)).size, structures);
    for (const s of P.STRUCT) {
      const d = P.make(s.v, `Test ${s.v}`);
      for (let a = 0; a < Math.max(...s.effects.map((m) => P.ALG[m.size].length)); a += 1) {
        for (const m of s.effects) P.setAlgorithm(d, m.i, a % P.ALG[m.size].length);
        const back = P.fromBody(P.body(d, 9)); assert.equal(back.n, 9); assert.equal(back.bank, 0); assert.deepEqual(back.d, d);
        if (a % 5) continue;
        for (const p of cards(d)) { const q = view(p, d), x = readParam(d, q); if (q.options) assert.ok(q.options.some(([v]) => v === x), `${s.name} ${p.key} ${q.label} ${x}`); else assert.ok(x >= q.min && x <= q.max, `${p.key} ${x}`); }
        const shown = cards(d).filter((p) => /_v\d+$/.test(p.key)).length, want = s.effects.reduce((n, m) => n + P.moduleOf(d, m.i).params.filter((p) => !p.hidden).length, 0); assert.equal(shown, want, 'a card for each value the unit shows');
      }
    }
  });

  test(`${name}: messages, pauses and what is held back`, () => {
    const d = P.make(1, 'Hello'), m = M.programMessage(9, d, 2);
    assert.deepEqual(Array.from(m.slice(0, 7)), [0xf0, 0, 0, 0x10, 2, id, 0x42]); assert.ok(Array.from(m.slice(1, -1)).every((x) => x < 128)); assert.equal(m.at(-1), 0xf7);
    assert.deepEqual(M.parse(m).data, d); assert.deepEqual(Array.from(M.valueMessage(1, 3, 200, 0)), [0xf0, 0, 0, 0x10, 0, id, 0x18, 0, 1, 0, 3, 1, 72, 0xf7]);
    assert.equal(def.gapAfter(m), 3000); assert.equal(def.gapAfter(M.valueMessage(1, 3, 4, 0)), 250); assert.equal(def.gapAfter(Uint8Array.of(0xc0, 1)), 1000);
    assert.equal(def.skipOnSend(m), null); for (const s of M.settingsMessages(M.initSettings(), 0)) assert.equal(def.skipOnSend(s), null);
    for (const c of [0x18, 0x20, 0x21, 0x22, 0x24, 0x40, 0x47, 0x48, 0x55]) assert.match(def.skipOnSend(M.msg(0, c, [0, 0, 0, 0, 0, 0])), /restart or clear/);
    const other = Uint8Array.from(m); other[5] ^= 1; assert.equal(def.recognise(other), false);
  });

  test(`${name}: reads programs with their preset values, names, both banks`, async () => {
    const api = apiOf(M), d = await prog.fetch(api); api.ctx.data.program = d;
    assert.equal(P.nameOf(d), `Demo ${M.unit.target + 1}`); assert.equal(M.waiting(d).length, 0); assert.ok(M.isLive(api.ctx)); assert.match(prog.warning(api.ctx), /^Value changes go to the program/);
    const names = []; await M.readNames(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, N); assert.equal(names[41], 'Demo 42');
    // a unit with another OS is refused: its modules have other numbers
    const old = apiOf(M); old.sim.state.mem.set(old.sim.state.mem.size ? [...old.sim.state.mem.keys()].at(0) + 22 : 0, 0x77); await assert.rejects(M.readProgram(old, 0, 1), /does not have OS/);
  });

  test(`${name}: live changes go to the program that plays; another structure waits for Store and load`, async () => {
    M.unit.target = 4; const api = apiOf(M), d = await prog.fetch(api), { ctx } = api; ctx.data.program = d;
    d.set(P.make(1, 'Live')); assert.equal(change(d, 'level', 50, ctx), null, 'the unit plays another program'); assert.match(prog.warning(ctx), /does not play this program yet/);
    api.send(prog.sendAll.build(d, ctx)); assert.ok(M.isLive(ctx)); assert.match(prog.sendAll.question(d, ctx), /user program 5/); const stored = api.sim.state.user.get(4).join();
    let out = change(d, 'level', 77, ctx); const io = P.structure(d).mods.findIndex((m) => m.role === P.OUTPUT); assert.deepEqual(out.map((m) => Array.from(m)), [Array.from(M.valueMessage(io, 1, 77, 0))]);
    const size = P.structure(d).effects[0].size, dly = P.ALG[size].findIndex((m) => m.name === 'Delay'); out = change(d, 'e0_alg', dly, ctx);
    if (P.quad) { assert.equal(out, null, 'the Quad can stop when a message changes an algorithm'); assert.equal(M.isLive(ctx), false); api.send(prog.sendAll.build(d, ctx)); } else assert.equal(M.parse(out[0]).kind, 'module');
    const time = P.moduleOf(d, 0).params.find((p) => p.time); out = change(d, `e0_v${time.i}`, 257, ctx); assert.deepEqual(out.map((m) => M.parse(m).value), [1, 1]); assert.equal(readParam(d, view(par(`e0_v${time.i}`), d)), 257);
    // a preset: its number goes out and its values are asked for; the answer fills the page
    out = change(d, 'e0_pre', 2, ctx); assert.deepEqual(out.map((m) => M.parse(m).kind), ['value', 'read']); assert.equal(M.waiting(d).length, 1); assert.ok(view(par('e0_v0'), d).hidden);
    const next = prog.receive(api.sim.handle(out[1])[1], d, ctx); assert.ok(next); d.set(next); assert.equal(M.waiting(d).length, 0); assert.ok(!view(par('e0_v0'), d).hidden); assert.ok(M.isLive(ctx)); assert.equal(readParam(d, view(par('e0_pre'), d)), 2);
    change(d, 'e0_v0', 11, ctx); assert.equal(readParam(d, view(par('e0_pre'), d)), 255, 'a changed value makes it Own values');
    // links: the whole modulation module; a new algorithm takes the links of the old one away
    out = change(d, 'l3_src', 129, ctx); assert.equal(M.parse(out[0]).values.length, 64); assert.ok(!view(par('lfo1s'), d).hidden); assert.ok(view(par('lfo2s'), d).hidden);
    assert.equal(change(d, 'structure', 3, ctx), null); assert.equal(M.isLive(ctx), false); assert.equal(api.sim.state.user.get(4).join() === stored, !P.quad);
    // another connection: nothing known of its unit
    const later = { ...ctx, loaded: new Set() }; api.send(prog.sendAll.build(d, ctx)); assert.ok(M.isLive(ctx)); assert.equal(M.isLive(later), false); M.unit.target = 0;
  });

  test(`${name}: a program change goes through the program map`, async () => {
    const api = apiOf(M), s = await sett.fetch(api); s.set([1, 60], M.S.map + 2 * 7); api.data = s; await M.sendSettings(api);
    await M.play(api, 1, 60); assert.deepEqual(api.sent.at(-1), [0xc0, 7]); await assert.rejects(M.play(api, 1, 99), /program map/); await assert.rejects(M.play(api, 0, 7), /user program 8/);
    assert.deepEqual(Array.from(M.write(P.make(1, 'x'), 7, api.ctx), (m) => m[0]), [0xf0], 'stored, not played');
  });

  test(`${name}: settings`, async () => {
    const api = apiOf(M), d = await sett.fetch(api); assert.equal(d.length, sett.size); api.data = d;
    assert.equal(await M.sendSettings(api), 0); d[2] = 33; assert.equal(await M.sendSettings(api), 1); assert.equal(api.sim.state.settings[2], 33);
    // on the store and level pages nothing goes out; the dialog asks again until the page is left
    d[2] = 34; api.sim.state.mem.set(M.PAGE_AT, 2); api.sent.length = 0; await assert.rejects(M.sendSettings(api), /Store page/);
    let asked = 0; assert.equal(await M.askAndSend({ ...api, confirm: async () => { if (++asked === 3) api.sim.state.mem.set(M.PAGE_AT, 0); return true; } }), true); assert.equal(asked, 3);
    assert.equal(api.sim.state.settings[2], 34); api.sim.state.mem.set(M.PAGE_AT, 4); assert.equal(await M.askAndSend({ ...api, confirm: async () => ++asked < 5 }), false); api.sim.state.mem.set(M.PAGE_AT, 0);
    assert.ok(def.sendQuestion(M.settingsMessages(d, 0))); assert.equal(!!def.sendQuestion([M.programMessage(3, P.make(1, 'Lib'), 0)]), !P.quad);
    for (const p of M.settingsParams) { const v = p.options ? p.options.at(-1)[0] : p.max; writeParam(d, p, v, api.ctx); assert.equal(readParam(d, p), v, p.key); }
    assert.equal(await M.sendSettings(api), 2); assert.deepEqual(Array.from(api.sim.state.settings), Array.from(d));
    assert.deepEqual(sett.fromSyx(M.settingsMessages(d, 0)), d); const items = def.libraryItems([M.programMessage(3, P.make(1, 'Lib'), 0), ...M.settingsMessages(d, 0)]); assert.deepEqual(items.map((x) => x.object), ['program', 'settings']); assert.deepEqual(items[1].data, d);
  });

  test(`${name}: while a new algorithm waits, nothing of that effect goes out and the unit's algorithm stays known`, async () => {
    M.unit.target = 4; const api = apiOf(M), d = await prog.fetch(api), { ctx } = api; ctx.data.program = d; d.set(P.make(1, 'Wait')); api.send(prog.sendAll.build(d, ctx)); assert.ok(M.isLive(ctx));
    const at = P.at(P.structure(d).effects[0].i), size = P.structure(d).effects[0].size, had = M.unit.mirror[at], before = Uint8Array.from(d), stereo = P.ALG[size].findIndex((m) => m.name === 'Delay');
    // held back: the Quad never sends an algorithm alone; the Studio 400 holds it while something else waits (here a source's value)
    if (P.quad) assert.equal(change(d, 'e0_alg', stereo, ctx), null); else { const level = d[AT.sources]; d[AT.sources] = level ^ 1; assert.equal(change(d, 'e0_alg', stereo, ctx), null); d[AT.sources] = level; }
    for (const [key, v] of [['e0_v0', 11], ['e0_v1', 12], ['e0_on', 0], ['e0_on', 1], ['e0_pre', 1], ['e0_only', 1], ['e0_pre', 255], ['level', 40], ['e1_on', 0]]) { if (key !== 'e0_only' || !view(par(key), d).hidden) { const out = (change(d, key, v, ctx) || []).filter((m) => M.parse(m).kind !== 'read'); if (P.quad || key !== 'e0_pre') assert.deepEqual(out, [], `${key} waits too`); } if (!P.quad && key === 'e0_pre') break; }
    assert.equal(M.unit.mirror[at], had, 'the mirror keeps the algorithm the unit has'); assert.equal(M.isLive(ctx), false);
    { const q = Uint8Array.from(d); for (const i of M.waiting(q)) M.fillPreset(q, i, P.moduleOf(q, i).params.map((p) => P.neutral(p, P.moduleOf(q, i)))); d.set(q); }
    api.send(prog.sendAll.build(d, ctx)); assert.equal(M.unit.mirror[at] & 127, stereo); assert.ok(M.isLive(ctx)); const x = change(d, 'e0_v1', 13, ctx) || change(d, 'e0_v0', 14, ctx); assert.ok(x?.length, 'after Store and load values go out again');
    // back to the program the unit has (Undo): live again without a send
    const now = Uint8Array.from(d); change(d, 'e0_alg', before[at] & 127, ctx); if (P.quad) assert.equal(M.isLive(ctx), false); d.set(now); if (P.quad) assert.ok(M.isLive(ctx)); M.unit.target = 0;
  });

  test(`${name}: translators`, () => {
    const d = M.init(); P.setName(d, 'Mine'); const c = M.toCommon(d); assert.ok(c.effects.reverb && c.effects.delay); assert.equal(c.name, 'Mine');
    assert.deepEqual(M.fromCommon(c).data, d); const g = M.fromCommon({ ...c, extra: undefined }), back = M.toCommon(g.data); assert.ok(Math.abs(back.effects.reverb.time - c.effects.reverb.time) < 0.02); assert.ok(Math.abs(back.effects.delay.time - c.effects.delay.time) < 0.02);
    const O = P.quad ? S : Q, far = O.fromCommon(c); assert.ok(O.toCommon(far.data).effects.reverb, 'the other unit takes it'); assert.equal(far.data.length, SIZE);
    assert.ok(M.fromCommon({ name: 'None', effects: {} }).report.dropped.length); assert.ok(AT.links + 7 * LINKS < SIZE && MOD > 40);
  });
}
