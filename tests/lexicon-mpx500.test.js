// Lexicon MPX 500 (OS 2.02, 1.04) and MPX 100 (js/devices/defs/lexicon-mpx500-common.js): layouts, values, messages, stores and translator, against the
// simulator. The units' own OSs run in lexicon-mpx500-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def500, { _test as T500 } from '../js/devices/defs/lexicon-mpx500.js';
import def100, { _test as T100 } from '../js/devices/defs/lexicon-mpx100.js';
import * as M from '../js/devices/defs/lexicon-mpx500-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const CASES = [['MPX 500, OS 2.02', def500, T500, false, 2, 0x14, 64], ['MPX 500, OS 1.04', def500, T500, false, 1, 0x14, 30], ['MPX 100', def100, T100, true, 1, 0x0e, 16]];
const list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), same = (a, b) => assert.deepEqual([...a], [...b]);
/** A simulated unit behind the framework's api. */
function open(def, T, os, o = {}) {
  const sim = def.simulate({ os, ...o }), kept = [], toasts = [], ctx = { channel: 0, data: {} }, send = (m) => sim.handle(Uint8Array.from(m)) ?? [];
  Object.assign(T.unit, { os, undo: [], ready: null, saved: false, calm: 0 });
  const g = { ctx, demo: true, entry: { id: 'x' }, emit() {}, host: { library: { put: async (e) => kept.push(e) } }, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('no answer'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, kept, toasts, ctx, send, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send), setData() {} } };
}

for (const [name, def, T, h100, os, product, users] of CASES) {
  const [program, sound, system] = def.objects;
  test(`${name}: every shown control reaches the unit`, () => {
    const u = open(def, T, os);
    for (let a = 0; a < 9; a++) for (let f = 0; f < (a < 4 ? 1 : 2 * M.PAIRS[a][1].length); f++) {
      const d = M.startSound(a, 'Test', h100); M.startAlgorithm(d, a, f, h100); if (h100) d.fill(0, 0, M.S.alg); list(sound.sendAll.build(d, u.ctx)).forEach(u.send);
      for (const p of T.params) { const w = { ...p, ...p.dynamic?.(d, u.ctx) }; if (w.hidden || ['alg', 'kind', 'order', 'route', 'bpm'].includes(p.key) || /^[tn]\d/.test(p.key)) continue; const v = w.options ? w.options.at(-1)[0] : w.max; writeParam(d, w, v); const msgs = list(p.send(v, u.ctx, d)); msgs.forEach((m) => { assert.equal(def.neverSend(Uint8Array.from(m)), null, `${p.key} ${v}`); u.send(m); }); }
      for (const id of M.idsIn(d)) assert.equal(M.rd(u.sim.state.sound, M.valAt(id)), M.rd(d, M.valAt(id)), `${a}/${f} ${M.PARAMS[id][0]}`);
      same(sound.decode(Uint8Array.from(u.send(sound.request(u.ctx))[0])).slice(M.S.val), u.sim.state.sound.slice(M.S.val));
    }
  });
  test(`${name}: a new algorithm shows only its own settings`, () => {
    const d = M.startSound(0, 'Test', h100), shown = () => T.params.filter((p) => p.section === 'sound' && !p.dynamic?.(d)?.hidden).map((p) => p.group);
    assert.ok(shown().includes('Chamber') || shown().includes(M.ALG_NAMES[0]));
    const alg = T.params.find((p) => p.key === 'alg'), kind = T.params.find((p) => p.key === 'kind'), route = T.params.find((p) => p.key === 'route');
    alg.set(d, 5); assert.deepEqual(kind.dynamic(d).options.map(([, t]) => t), M.PAIRS[5][1]); kind.set(d, kind.dynamic(d).options[1][0]); route.set(d, 0);
    assert.ok(shown().includes('Rotary') && !shown().includes('Pitch')); assert.equal(T.routing(d).length, 1); route.set(d, 2); assert.equal(T.routing(d).length, 2);
  });
  test(`${name}: the settings, one by one and as a file`, () => {
    const u = open(def, T, os), d = system.decode(Uint8Array.from(u.send(system.request(u.ctx))[0]));
    for (const p of T.sysParams) { const w = { ...p, ...p.dynamic?.(d) }; if (w.hidden || /thru|channel/.test(p.key)) continue; const v = w.options ? w.options.at(-1)[0] : 5; writeParam(d, w, v); list(p.send(v, u.ctx, d)).forEach((m) => { assert.equal(def.neverSend(Uint8Array.from(m)), null, p.key); u.send(m); }); }
    const has = (x) => [...x].map((v, i) => (M.sysThere(T.rows[i], os) ? v : 0)); assert.deepEqual(has(u.sim.state.system), has(d));
    const file = Uint8Array.from(d), at = (k) => T.rows.findIndex((r) => r[0] === k); file[at('thru')] = 0; file[at('channel')] = 5; const [m] = def.rewriteOnSend(Uint8Array.from(system.toSyx(file, u.ctx)), u.ctx); u.send(m);
    assert.equal(u.sim.state.system[at('thru')], 1, 'the unit still answers'); assert.equal(u.sim.state.system[at('channel')], h100 ? 0 : 1, 'and stays on its channel');
  });
  test(`${name}: a store reads the bank, keeps the others, has a backup, a check and Put back`, async () => {
    const u = open(def, T, os), was = u.sim.state.user.map((r) => (r ? [...r] : null)), slot = users - 1, r = M.tidyRecord(program.init(), h100, os), draft = list(program.slots.store(0, slot, u.ctx, r));
    assert.match(def.neverSend(Uint8Array.from(draft[0])), /not put into the bank/); assert.match(program.slots.storeQuestion(0, slot, u.ctx, r), /replaces/); assert.match(def.sendQuestion(draft).text, /^Replace 1 user program on/);
    assert.equal(await def.beforeWrite(u.api, draft), true); assert.equal(def.neverSend(Uint8Array.from(draft[0])), null); const msgs = list(program.slots.store(0, slot, u.ctx, r)); same(msgs[0], draft[0]); msgs.forEach(u.send);
    assert.equal(await program.slots.stored(u.api, 0, slot, r), true); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); u.sim.state.user.forEach((x, i) => { if (i !== slot) assert.deepEqual(x ? [...x] : null, was[i], `program ${i + 1}`); });
    assert.equal(u.kept.length, 1); const items = def.libraryItems(M.range(def.requests.length - 2).map((i) => u.send(def.requests[1 + i].bytes(u.ctx))[0])); assert.ok(items.some((x) => x.key === `u${slot}`));
    assert.equal(program.actions[0].available(), true); await program.actions[0].run(u.api); assert.deepEqual(u.sim.state.user[slot] ? [...u.sim.state.user[slot]] : null, was[slot]);
    const names = []; await program.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, users);
    await assert.rejects(def.beforeWrite(u.api, [T.draft(users, r, u.ctx)]), /user programs/);
  });
  test(`${name}: user programs of a file go beside those of the unit`, async () => {
    const u = open(def, T, os), file = u.send(def.requests[1].bytes(u.ctx))[0], item = def.libraryItems([file])[1], before = u.sim.state.user.map((r) => (r ? [...r] : null)); u.sim.state.user[1] = null; u.sim.state.user[2] = M.tidyRecord(T.startRecord(), h100, os); const two = [...u.sim.state.user[2]];
    const msgs = item.msgs.map((m) => Uint8Array.from(m)); assert.equal(def.skipOnSend(msgs[0]), null); await def.beforeWrite(u.api, msgs); msgs.forEach(u.send); assert.deepEqual([...u.sim.state.user[1]], before[1]); assert.deepEqual([...u.sim.state.user[2]], two);
  });
  test(`${name}: what can stop or erase the unit is never sent`, () => {
    T.unit.os = os; const bad = [M.setValue(product, 0, [1, 3], 1), M.setValue(product, 0, [1, 4], 1), M.setValue(product, 0, h100 ? [0, 8] : [0, 16], 0, 2), M.setValue(product, 0, h100 ? [0, 10] : [0, 19], 300, 2), M.setValue(product, 0, [4, 0, 0], 1, 1), M.message(product, 0, 6, [2, 2, 0, 0, 0, 0, 0]), M.message(product, 0, 0x10, [0, 0, 0, 0]), [0xf0, 6, product, 0, 1, 1, 0xf7]];
    for (const m of bad.slice(h100 ? 1 : 0)) assert.ok(def.neverSend(Uint8Array.from(m)), m.join()); assert.equal(def.neverSend(Uint8Array.from([0xf0, 0x7e, 0, 6, 1, 0xf7])), null); assert.equal(def.recognise(Uint8Array.from([0xf0, 6, product ^ 1, 0, 0x0e, 0xf7])), false);
  });
  test(`${name}: programs load and translate`, async () => {
    const u = open(def, T, os), d = await program.slots.fetch(u.api, 1, 40); assert.equal(d[M.R.src], 40); const rec = await program.slots.fetch(u.api, 0, 1); same(rec, u.sim.state.user[1]);
    for (const o of [program, sound]) {
      const x = o === program ? rec : sound.init(), back = o.fromCommon(o.toCommon(x)); same(back.data, o === program ? x : M.tidySound(x, h100));
      for (const fx of [{ reverb: { type: 'Hall', time: 0.2, level: 0.6 } }, { delay: { ms: 400, feedback: 0.3 } }, { reverb: { type: 'Plate' }, chorus: { rate: 0.2, depth: 0.5 } }, { flanger: { rate: 0.1 }, reverb: {} }, { modulation: { type: 'Tremolo', hz: 4 } }, {}]) { const r = o.fromCommon({ name: 'Other', effects: fx }); assert.equal(r.data.length, o.size); list(o.sendAll.build(r.data, u.ctx)).forEach((m) => assert.equal(def.neverSend(Uint8Array.from(m)), null)); }
    }
    const s = sound.fromCommon({ name: 'Echo', effects: { delay: { ms: 400, feedback: 0.3 } } }).data; assert.equal(M.PAIRS[M.algOf(s)][0], 'Delay'); const tap = T.params.find((p) => p.key === `p${M.idsIn(s).find((id) => M.PARAMS[id][0] === 'Tap time Left 1')}`); assert.equal({ ...tap, ...tap.dynamic(s) }.format(readParam(s, tap)), '400 ms');
  });
}

test('a sound goes from the MPX 500 to the MPX 100 and back', () => {
  const a = def500.objects[1], b = def100.objects[1], d = a.init(); T500.params.find((p) => p.key === 'a0').set(d, 2); const x = b.fromCommon(a.toCommon(d)).data, y = a.fromCommon(b.toCommon(x)).data;
  same(x.slice(M.S.val, M.S.val + 42), d.slice(M.S.val, M.S.val + 42)); assert.equal(x[M.S.adj], 2); assert.ok(Math.abs(M.rd(y, M.S.adj + 10) - M.rd(d, M.S.adj + 10)) <= 1); assert.equal(y[M.S.level], d[M.S.level]);
});
test('patches: Adjust and tempo move their settings, without gaps and in order', () => {
  const d = M.startSound(0, 'Test'), p = (k) => T500.params.find((x) => x.key === k); p('a0').set(d, 2); p('a1').set(d, 3); p('adjust').set(d, 0); assert.equal(M.rd(d, M.S.val + 2), 0); p('adjust').set(d, 127); assert.equal(M.rd(d, M.S.val + 2), 63);
  p('a0').set(d, 0); assert.deepEqual([d[M.S.adj], d[M.S.adj + 12]], [3, 0], 'the next one moves up'); assert.equal(p('a2').dynamic(d).hidden, true);
  p('bpm').set(d, 120); p('t0').set(d, 10); p('t1').set(d, 8); assert.deepEqual([d[M.S.tempo], d[M.S.tempo + 3]], [8, 10]); assert.equal(M.rd(d, M.S.val + 14), 250); p('bpm').set(d, 60); assert.equal(M.rd(d, M.S.val + 14), 500);
});
