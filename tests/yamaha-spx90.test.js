// Yamaha SPX90 / SPX90II: the editor's messages, parameters, Send, tables, demo-mode model, translator and pacing. The
// units' own programs in an emulator check the same: tests/yamaha-spx90-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import spx, * as D from '../js/devices/defs/yamaha-spx90.js';
import * as M from '../js/devices/defs/yamaha-spx90-common.js';
import { setWord, word } from '../js/devices/defs/yamaha-spx1000-common.js';

const { effect, system, unit } = D._test;
const { O, BANK } = M;
const hex = (d) => Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
const loaded = {}, ctx = (extra = {}) => ({ channel: 0, data: { system: D.initSystem(), ...extra }, names: {}, loaded });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const E = (d, label) => effect.params.find((p) => p.label === label && !view(p, d).hidden);
const fresh = (model = 0) => { D.forget(); Object.assign(unit, { model, target: 90 }); };

test('SPX90: dumps and requests: nybbles, count, checksum', () => {
  fresh();
  const d = D.start(18), m = M.memoryDump(2, 45, d), x = M.parse(m);
  assert.deepEqual(m.slice(0, 16), [0xf0, 0x43, 2, 0x7e, 0x00, 0x58, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x33, 0x32, 0x4d, 45]);
  assert.deepEqual([m.length, x.kind, x.ch, x.m, x.ok, hex(x.data)], [96, 'memory', 2, 45, true, hex(d)]);
  m[20] ^= 1;
  assert.equal(M.parse(m).ok, false);
  const t = D.initSystem(), k = M.bankDump(0, 3, t.subarray(0, BANK));
  assert.deepEqual([k.length, k[4], k[5], hex(M.parse(k).table)], [147, 1, 0x0b, hex(t.subarray(0, BANK))]);
  assert.deepEqual(M.request(0, 'M', 5).slice(0, 4), [0xf0, 0x43, 0x20, 0x7e]);
  assert.equal(M.parse([0xf0, 0x43, 0, 0x7e, 0, 0, 0xf7]), null);
});

test('SPX90: every shown parameter of every type has its text on both units; the page can write every choice', () => {
  for (const model of [0, 1]) {
    fresh(model);
    for (let t = 1; t <= 30; t++) {
      const d = D.start(t);
      assert.equal(hex(D.fit(d)), hex(d), `type ${t} is inside its ranges`);
      assert.deepEqual(D.beyond(D.start(t, 0, 1), 1).length, 0);
      for (const p of effect.params) {
        const v = view(p, d);
        if (v.hidden) continue;
        const x = readParam(d, v), a = paramRange(p), b = paramRange(v), was = hex(d);
        assert.ok(b.min >= a.min && b.max <= a.max, `${t} ${p.key}`);
        if (v.options) assert.ok(v.options.some(([y]) => y === x), `${t} ${p.key} ${x}`);
        assert.ok(String(formatParam(v, x)).trim(), `${t} ${p.key}`);
        writeParam(d, v, x);
        assert.equal(hex(d), was, `${t} ${p.key} writes what it read`);
      }
    }
  }
  fresh();
});

test('SPX90: the first SPX90 has smaller ranges and no TRG. MSK in FREEZE A', () => {
  fresh();
  const d = D.start(7), p = E(d, 'DLY'), f = D.start(25);
  assert.equal(paramRange(view(p, d)).max, 20000);
  assert.ok(E(f, 'TRG. MSK'));
  setWord(d, p.offset, 15000);
  const who = E(d, 'Unit');
  writeParam(d, who, 1); who.after(d);
  assert.deepEqual([unit.model, word(d, p.offset), paramRange(view(p, d)).max], [1, 5000, 5000]);
  assert.equal(E(f, 'TRG. MSK'), undefined);
  assert.deepEqual(D.beyond(D.start(25, 0, 0), 1), ['END', 'TRG. MSK']);
  fresh();
});

test('SPX90: a new program type starts with neutral values, an own title and BYPASS kept; typed values', () => {
  fresh();
  const d = D.setTitle(D.start(1), 'My sound'), p = E(d, 'Program type');
  d[O.type] |= 0x80;
  writeParam(d, p, 12); p.after(d, 12);
  assert.deepEqual([D.nameOf(d), d[O.type]], ['My sound', 0x8c]);
  assert.equal(hex(d.subarray(16, O.type)), hex(D.start(12).subarray(16, O.type)));
  const q = D.start(1), w = E(q, 'Program type');
  writeParam(q, w, 25); w.after(q, 25);
  assert.equal(hex(q), hex(D.start(25)), 'a title nobody changed follows the type');
  const t = E(D.start(1), 'REV TIME');
  assert.match(String(formatParam(t, t.parse('2.6s'))), /^2\.6/);
});

test('SPX90: Send stores in a user memory and plays it; a bank is selected only where needed', () => {
  fresh(); unit.target = 52;
  const c = ctx(), d = D.start(6), out = effect.sendAll.build(d, c);
  assert.deepEqual([out.length, M.parse(out[0]).kind, M.parse(out[0]).m], [2, 'memory', 52]);
  assert.deepEqual(out[1], [0xc0, 51]);
  c.data.system[BANK * 2 + 10] = 60; c.data.system[BANK + 1 + 59] = 1;
  assert.deepEqual(D.playMessages(60, c), [M.selectBank(0, 1), [0xc0, 59]]);
  c.data.system.fill(1);
  assert.deepEqual(D.playMessages(53, c), [], 'no table holds it');
  assert.match(effect.sendAll.question(d, c), /memory 52/);
  assert.equal(effect.slots.writable(0), false);
  fresh();
});

test('SPX90: the byte the unit does not store: the nearest value goes out and the page says what happens', () => {
  fresh();
  const d = D.start(30), n = D.ninthAfter(d, 200);
  assert.deepEqual([n.name, n.want, n.got], ['DELAY', 10, 200]);
  setWord(d, O.ninth, 1000);
  assert.equal(D.ninthAfter(d, 200).got, 968);
  assert.equal(D.ninthAfter(D.start(1), 7), null);
  assert.equal(D.ninthAfter(D.start(25), 5).got, 261, 'inside 10-2000');
  const g = D.start(18); setWord(g, O.ninth, 1);
  assert.match(effect.sendAll.question(g, ctx()), /MIDI TRG\. stays as it is/);
  unit.kept.set(90, 0);
  assert.match(effect.sendAll.question(g, ctx()), /MIDI TRG\. will be OFF/);
  unit.kept.set(90, 1);
  assert.doesNotMatch(effect.sendAll.question(g, ctx()), /MIDI TRG/);
  fresh();
});

/** An editor api on the demo unit. */
function link(sim) {
  const c = ctx(), toasts = [], sent = [];
  const handle = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const client = { send: async (m) => handle(m), request: async (m, { match }) => { const r = handle(m).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } };
  return { toasts, sent, api: { ctx: c, g: { client, connected: true, ctx: c, emit() {} }, toast: (t) => toasts.push(t), confirm: async () => true, send: (o) => o.forEach(handle) } };
}

test('SPX90: the editor finds out the unit, reads and plays; before a store it keeps what it replaces', async () => {
  for (const model of [0, 1]) {
    fresh(1 - model); D.meet({ ctx: ctx() }).catch(() => {}); D.forget();
    const sim = spx.simulate(model), { api, toasts } = link(sim), a = { ...api };
    const d = await effect.slots.fetch(a, 1, 4);
    assert.deepEqual([unit.model, sim.state.playing, unit.target], [model, 35, 35]);
    assert.equal(hex(d), hex(sim.state.memories[34]));
    const g = D.start(18), was = hex(sim.state.memories[34]); setWord(g, O.ninth, 1);
    const kept = sim.state.memories[34][O.kept], msgs = effect.slots.store(1, 4, api.ctx, g);
    assert.equal(await D._test.beforeWrite(api, msgs), true);
    effect.slots.store(1, 4, api.ctx, g).forEach((m) => sim.handle(Uint8Array.from(m)));
    assert.equal(sim.state.memories[34][O.kept], kept);
    if (!(kept & 1)) assert.match(toasts.join(), /Memory 35 keeps MIDI TRG\./);
    assert.equal(effect.actions[0].available(), true);
    await effect.actions[0].run(api);
    assert.equal(hex(sim.state.memories[34]), was);
  }
  fresh();
});

test('SPX90: tables change the unit only once read; a table that is sent makes OMNI channel 1', async () => {
  fresh();
  const s = D.initSystem(), p = system.params.find((x) => x.key === 'b2p3');
  assert.deepEqual(system.sendParam(p, 1, s, ctx()), []);
  assert.match(system.sendAll.question(), /have not been read/);
  const sim = spx.simulate(), { api } = link(sim);
  const d = await system.fetch(api);
  writeParam(d, p, 0);
  for (const m of system.sendParam(p, 0, d, ctx())) sim.handle(Uint8Array.from(m));
  assert.deepEqual([sim.state.tables[BANK * 2 + 4], sim.state.channels[2], sim.state.channels[1]], [0, 1, 0]);
  assert.deepEqual(system.sendParam(system.params[0], 3, d, ctx()), [M.selectBank(0, 4)]);
  assert.equal(hex(system.fromSyx(system.sendAll.build(d, ctx()).map((m) => Uint8Array.from(m)))), hex(d));
  assert.match(system.note, /OMNI/);
  fresh();
});

test('SPX90: the demo model acts as the OS', () => {
  fresh();
  const sim = spx.simulate(), one = (m) => sim.handle(Uint8Array.from(m)), d = D.start(21);
  one(M.memoryDump(0, 60, d)); one(M.memoryDump(0, 5, d));
  assert.equal(hex(sim.state.memories[59].subarray(0, O.kept)), hex(d.subarray(0, O.kept)));
  assert.notEqual(hex(sim.state.memories[4]), hex(d), 'ROM');
  assert.notEqual(hex(sim.state.buffer), hex(sim.state.memories[59]), 'stored, not played');
  one([0xc0, 59]);
  assert.equal(hex(sim.state.buffer), hex(sim.state.memories[59]));
  sim.state.channel = 17;
  assert.deepEqual(one(M.request(0, 'M', 1)), [], 'channel OFF');
});

test('SPX90: translator exact within the family, approximate from others', () => {
  fresh();
  const d = D.start(28), back = effect.fromCommon(effect.toCommon(d), effect.init());
  assert.equal(hex(back.data), hex(d));
  const other = (effects) => effect.fromCommon({ kind: 'effect', name: 'Other', effects }, effect.init()).data;
  const r = other({ reverb: { level: 0.5, seconds: 2.5, preDelayMs: 40 }, delay: { level: 0.3, ms: 300 } });
  assert.deepEqual([D.typeOf(r), D.nameOf(r), effect.toCommon(r).effects.reverb.preDelayMs, effect.toCommon(r).effects.reverb.level], [1, 'Other', 40, 0.5]);
  assert.ok(Math.abs(effect.toCommon(r).effects.reverb.seconds - 2.5) < 0.2);
  assert.deepEqual([D.typeOf(other({ delay: { ms: 300 } })), D.typeOf(other({ delay: { ms: 1500 } }))], [8, 7]);
  const c = effect.toCommon(other({ chorus: { level: 1, hz: 0.8, depth: 0.6 } })).effects;
  assert.deepEqual([c.chorus.hz, c.chorus.depth], [0.8, 0.6]);
  const e = D.eqBandsOf(other({ eq: { bands: [{ hz: 500, gain: 4, q: 1 }, { hz: 3000, gain: -6, q: 2 }] } }));
  assert.deepEqual(e.map((b) => b.gain), [4, -6]);
});

test('SPX90: pacing, files, library items, complete dump, Set on the unit first', () => {
  fresh();
  const g = (m) => spx.gapAfter(Uint8Array.from(m)), d = D.start(1), dump = M.memoryDump(0, 41, d), raw = Uint8Array.from(dump);
  assert.ok(g([0xc0, 1]) >= 295 && g(dump) >= 3);
  assert.ok(spx.recognise(raw) && !spx.recognise(Uint8Array.from(M.request(0, 'T', 1))));
  assert.equal(spx.rewriteOnSend(raw, ctx()), null);
  assert.equal(M.parse(spx.rewriteOnSend(raw, { ...ctx(), channel: 4 })[0]).ch, 4);
  assert.match(spx.skipOnSend(Uint8Array.from(M.memoryDump(0, 3, d))), /ROM/);
  assert.equal(spx.skipOnSend(raw), null);
  assert.deepEqual(spx.libraryItems([raw, Uint8Array.from(M.bankDump(0, 2, D.initSystem().subarray(0, BANK)))]).map((x) => x.object), ['effect', 'system']);
  assert.equal(spx.fullDump.length, 64);
  assert.match(spx.describe(raw), /memory 41/);
  for (const u of spx.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}`);
});
