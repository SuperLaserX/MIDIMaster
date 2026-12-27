// Lexicon 300 and 300L: the editor against the units' own software (3.00 and 3.5L) in an emulator (tools/lexicon/300). Skipped where the
// ROM files are not there. Whole messages go in at the unit's own MIDI receiver with the pauses of the editor; wrong headers must be ignored.
import test from 'node:test';
import assert from 'node:assert/strict';
import def300, { _test as T300 } from '../js/devices/defs/lexicon-m300.js';
import def300L, { _test as T300L } from '../js/devices/defs/lexicon-300l.js';
import * as F from '../js/devices/defs/lexicon-300-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const drv = await import('../tools/lexicon/300/driver.mjs').catch(() => null), list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]);
const same = (a, b, t = 'bytes') => { const x = [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} not ${b[i]}`])); assert.equal(a.length, b.length, t); assert.equal(x.join(', '), '', `${t}: ${x.slice(0, 8).join(', ')}`); };
const P = (o, k) => o.params.find((p) => p.key === k), O = (def, k) => def.objects.find((o) => o.key === k), U8 = (m) => Uint8Array.from(m);
for (const [name, def, T, version] of [['300', def300, T300, '300'], ['300L', def300L, T300L, '35L']]) {
  const skip = !drv?.present(version) && 'no ROM files', m = T.m; let shared;
  function open() {
    const u = new drv.Unit(version).start(), ctx = { channel: 0 }, toasts = [], send = (x) => u.midi([...x], def.isRequest(U8(x)) ? 6e5 : Math.max(5e4, 1000 * T.gapAfter(U8(x))));
    const g = { ctx, channel: 0, data: {}, emit() {}, setSlotName() {}, setObjectData(k, d) { g.data[k] = d; }, client: { send: async (x) => { send(x); }, request: async (x, { match }) => { const r = send(x).map(U8).find((y) => match(null, y)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
    return { u, g, ctx, send, toasts, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send) } };
  }
  const unit = () => (shared ??= open()), set = (e, o, d, key, v) => { const p = P(o, key); writeParam(d, p, v); for (const x of list(p.send ? p.send(readParam(d, p), e.ctx, d) : o.sendParam(p, readParam(d, p), d, e.ctx))) e.send(x); };
  const setup = (e, c) => { const s = F.startSetup(m, c, 'TEST SETUP'); e.api.send(O(def, 'setup').sendAll.build(s, e.ctx)); return s; };

  test(`${name}: every algorithm, its settings and patches reach the unit and come back`, { skip }, async () => {
    // A pitch shift keeps the emulator busy (no sound processor answers it), and later loads come too late: each gets a unit of its own.
    const pitch = (a) => a.id === 4 || a.id === 7;
    for (const [c, algos] of [[0, F.ALGOS.filter((a) => !a.split && !pitch(a))], [1, F.ALGOS.filter((a) => a.split && !pitch(a))], ...F.ALGOS.filter(pitch).map((a) => [Number(a.split), [a]])]) {
      const e = pitch(algos[0]) ? open() : unit(); await T.unprotect(e.api); setup(e, c);
      for (const a of algos) {
        const at = c && a.id % 2 ? 'B' : 'A', o = O(def, `effect${at}`), d = F.startEffect(m, a.id, `ALG ${a.id}`); e.api.send(o.sendAll.build(d, e.ctx)); same(await o.fetch(e.api), d, `algorithm ${a.id} ${at}`);
        for (const p of o.params.filter((x) => x.key.startsWith(`a${a.id}n`))) { const w = { ...p, ...p.dynamic(d) }, v = w.options ? w.options[w.options.length * 2 / 3 | 0][0] : Math.min(16000, w.max * 2 / 3 | 0); set(e, o, d, p.key, v); }
        for (const [k, v] of [['src0', 5], ['dst0', a.settings[0].n], ['scl0', -40], ['thr0', 30], ['src3', 40], ['dst3', a.settings[1 % a.settings.length].n], ['scl3', 100], ['thr3', 3]]) set(e, o, d, k, v);
        same(await o.fetch(e.api), d, `edits of algorithm ${a.id} ${at}`);
        if (a.id === 5) { set(e, o, d, 'a5n9', 20000); same(await o.fetch(e.api), d, 'a long delay'); }
      }
    }
  });
  test(`${name}: setups of the three configurations`, { skip }, async () => {
    const e = unit(), o = O(def, 'setup');
    for (const c of [1, 2, 0]) {
      const d = setup(e, c); const now = await o.fetch(e.api); for (const at of [25, 31]) { assert.equal(now[at - 1], 0); now[at] = d[at]; } /* the unit moves the target of an empty patch */ same(now, d, `configuration ${c}`);
      for (const l of F.LEVELS[c]) { const p = P(o, `c${c}n${l.n}`), n = p.options.length; set(e, o, d, p.key, p.options[Math.floor(n * 0.6)][0]); }
      for (const [k, v] of [['lfoShape', 2], ['lfoRate', 100], ['meterL', 1], ['meterR', 2], ['knob', 7], ['src0', 3], ['dst0', F.LEVELS[c][0].n], ['scl0', 50], ['thr0', 9], ['src1', 12], ['dst1', F.LEVELS[c][1].n], ['scl1', -30], ['thr1', 0]]) set(e, o, d, k, v);
      const n = P(o, 'effA').dynamic(d).options.map(([x]) => x).find((x) => x < 128 && x !== d[13]); set(e, o, d, 'effA', n); same(await o.fetch(e.api), d, `edits of configuration ${c}`); assert.equal(F.nameOf(await O(def, 'effectA').fetch(e.api)), m.effectNames[n]);
    }
  });
  test(`${name}: registers are stored, read back and put back; the memory protection is told`, { skip }, async () => {
    const e = unit(); T.unit.undo = [];
    for (const [key, what, d] of [['effectA', 'effect', F.startEffect(m, 2, 'STORED')], ['setup', 'setup', F.startSetup(m, 1, 'STORED')]]) {
      const o = O(def, key), ask = async (i) => { const r = e.send(F.request(what === 'setup' ? 6 : 7, 0, i, 0)).map(U8).map(F.parse).find((x) => x?.kind === what); return r.data; }, was = await ask(9), msgs = o.slots.store(0, 9, e.ctx, d).map(U8);
      await def.beforeWrite(e.api, msgs); e.api.send(msgs); assert.deepEqual(await def.afterSend(e.api, msgs), { lost: [], unread: [] }); same(await ask(9), d); assert.equal(await T.putBack.run(e.api), true); same(await ask(9), was);
      e.send(F.valueMessage(0, 25, 0, 0)); e.api.send(msgs); same(await ask(9), was); assert.equal((await def.afterSend(e.api, msgs)).lost.length, 1); await T.unprotect(e.api);
      e.api.send(msgs); const got = await o.slots.fetch(e.api, 0, 9); same(got, d); if (key === 'setup') same(await o.fetch(e.api), d);
    }
  });
  test(`${name}: factory programs, program map, event list, settings`, { skip }, async () => {
    const e = unit(), S = O(def, 'setup'), A = O(def, 'effectA'), M = O(def, 'map'), E = O(def, 'events'), G = O(def, 'settings');
    for (const i of [0, 12]) { const d = await S.slots.fetch(e.api, 1, i); assert.equal(F.nameOf(d), m.setupNames[i]); const now = await S.fetch(e.api); if (name === '300L') now[16] = d[16]; same(now, d, `factory setup ${i}`); }
    if (name === '300L') { setup(e, 1); const n = m.algs.findIndex((x, i) => i > 127 && x !== 7); assert.equal(F.nameOf(await A.slots.fetch(e.api, 1, n)), m.effectNames[n]); }
    const map = M.init(); for (const i of [0, 5, 127]) map.set([i % 3, 10 + i % 9], 2 * i); const msgs = M.sendAll.build(map, e.ctx).map(U8); for (const i of [0, 5, 6, 127]) e.send(msgs[i]); assert.deepEqual(await def.afterSend(e.api, [0, 5, 6, 127].map((i) => msgs[i])), { lost: [], unread: [] });
    const ev = E.init(); ev.set([1, 2, 33, 14, 3, 21], 12); e.api.send(E.sendAll.build(ev, e.ctx)); same((await E.fetch(e.api)).slice(12, 18), ev.slice(12, 18));
    const s = await G.fetch(e.api); for (const [k, v] of [['s44', 150], ['s47', 20], ['s11', 2], ['s7', 2], ['s34', 1], ['s38', 0], ['s42', 2], ['s5', 1]]) set(e, G, s, k, v); same(await G.fetch(e.api), s);
  });
  test(`${name}: wrong headers, channels and damaged messages are ignored`, { skip }, async () => {
    const e = unit(), d = F.startEffect(m, 1, 'WRONG'), good = F.storeMessage(d, 12, 0), read = () => String(e.send(F.request(7, 0, 12, 0))[0]), was = read(), put = (i, v) => { const x = good.slice(); x[i] = v; return x; };
    for (const x of [put(1, 7), put(2, 2), put(3, good[3] | 5), put(20, good[20] ^ 1), put(good.length - 2, good.at(-2) ^ 1)]) { e.send(x); assert.equal(read(), was); }
    e.send(good); assert.notEqual(read(), was); assert.equal(e.send(F.request(7, 0, 12, 3)).length, 0); await T.findChannel.run(e.api); assert.equal(e.g.channel, 0);
  });
}
