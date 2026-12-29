// Korg phase8: the editor against its demo unit. The unit's own program: korg-phase8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-phase8.js';
import * as D from '../js/devices/defs/korg-phase8-data.js';
import { randomHits, evenHits, copyVariation, sameVoices, clearPart, drawMotion, lanesOf, readProgramFile } from '../js/devices/defs/korg-phase8-tools.js';
import { simulate, taken } from '../js/devices/defs/korg-phase8-sim.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';

const { M, upTo, AT } = D, { program, global, groove, live } = T;
function connect(sim = simulate(), channel = 0) {
  sim.state.global[0x1c] = channel; const sent = [], kept = [], ctx = { channel, loaded: new Set() };
  const client = { request: async (q, o) => { sent.push(Uint8Array.from(q)); for (const raw of sim.handle(Uint8Array.from(q))) if (o.match(null, raw)) return { raw }; throw new Error('No reply'); } };
  const g = { ctx, client, connected: true, loadedKeys: new Set(), entry: { id: 'korg-phase8' }, host: { library: { put: async (x) => kept.push(x) } }, objectData: {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); }, error: (e) => { throw e; }, setBusy() {}, emit() {} };
  return { sim, sent, kept, ctx, g, api: { g, client, ctx, confirm: async () => true, toast() {} } };
}
const out = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('every setting reaches the demo unit as its knob or in the whole program', () => {
  const { sim, ctx } = connect(simulate(), 4), d = Uint8Array.from(sim.state.edit); let knobs = 0;
  for (const p of program.params) for (const v of p.options ? p.options.map((x) => x[0]) : [0, 64, 127]) {
    writeShown(d, p, v, ctx); assert.equal(readParam(d, p, ctx), v, p.key);
    if (/m\d+$/.test(p.key) && v !== 64) continue; // (whole programs: a few of the 672 cells are enough)
    const l = out(program.sendParam(p, v, d, ctx)); assert.equal(l.length, 1); if (l[0].length === 3) knobs++; assert.equal(def.skipOnSend(Uint8Array.from(l[0])), null); sim.handle(Uint8Array.from(l[0]));
    if (!/^v?\d*shift$/.test(p.key)) assert.equal(readParam(sim.state.edit, p, ctx), v, p.key);
  }
  assert.ok(knobs > 50); assert.ok(D.isProgram(d));
});
test('reading, storing with a copy first, and playing a memory', async () => {
  const { sim, api, sent, kept, g } = connect(), d = D.initProgram(); D.putHits(d, 1, 6, [{ tick: 700, gate: 200 }]);
  assert.deepEqual(await program.fetch(api), sim.state.edit); const old = Uint8Array.from(sim.state.programs[2]), msgs = program.slots.store(0, 2, api.ctx, d);
  assert.match(def.sendQuestion(msgs).text, /program 3 /); assert.ok(await def.beforeWrite(api, msgs)); assert.equal(kept.length, 1); assert.deepEqual([...kept[0].bytes], [...M.store(api.ctx, 2, old)]);
  assert.ok(await def.beforeWrite(api, msgs)); assert.equal(kept.length, 1, 'one copy of a memory is enough'); sim.handle(msgs[0]); assert.deepEqual(await program.slots.fetch(api, 0, 2), d);
  sent.length = 0; await program.slots.play(api, 0, 2); assert.deepEqual(sim.state.edit, taken(d)); assert.deepEqual(g.objectData.program, d); assert.ok(sent.every((m) => m[0] === 0xf0));
  sim.state.programs[3].fill(127); await assert.rejects(program.slots.fetch(api, 0, 3), /holds no program/);
  const names = []; sim.state.programs[3] = D.initProgram(); await program.slots.scanBank(api, 0, (i, t) => names.push(t)); assert.equal(names.length, 8); assert.equal(names[3], 'no hits');
});
test('the pattern page: hits there and back, a voice that did not change keeps its bytes', () => {
  const { sim, api, g } = connect(); g.objectData.program = Uint8Array.from(sim.state.edit); const p = groove.patterns.open(api, 'E', 0); assert.equal(p.events.length, 11); assert.deepEqual([p.length, p.ppq], [768, 192]);
  groove.patterns.keep(api, 'E', 0, p); assert.deepEqual(g.objectData.program, sim.state.edit);
  const q = { ...p, events: [...p.events, { part: 'voices', tick: 767, note: 43, vel: 127, gate: 90 }] }; groove.patterns.keep(api, 'E', 0, q); assert.deepEqual(D.hitsOf(sim.state.edit, 0, 7), [{ tick: 767, gate: 90 }]);
  const a = AT.NOTES, n = 7 * 8 * 24; assert.deepEqual(sim.state.edit.slice(a, a + n), taken(g.objectData.program).slice(a, a + n)); assert.deepEqual(groove.patterns.open(api, 'E', 1).events, []);
  const full = D.fromModel({ ...p, events: upTo(6).map((k) => ({ part: 'voices', tick: 10 * k, note: 36, gate: 5 })).concat({ part: 'voices', tick: 0, note: 60, gate: 5 }) }, D.initProgram(), 0); assert.deepEqual([full.more, full.other], [2, 1]); assert.equal(D.hitsOf(full.data, 0, 0).length, 4);
});
test('what never goes out', () => {
  const ctx = { channel: 0 }, d = D.initProgram(), head = [0xf0, 0x42, 0x30, 0, 1, 0x7b], say = (...x) => Uint8Array.from([...head, ...x, 0xf7]), allowed = [];
  for (const fn of upTo(128)) if (!def.skipOnSend(say(fn))) allowed.push(fn); assert.deepEqual(allowed, [0x0e, 0x10]);
  for (const n of upTo(32)) assert.ok(def.skipOnSend(say(0x60, 0, n, 0)));
  for (const n of [8, 9, 64, 127]) { assert.ok(def.skipOnSend(M.askProgram(ctx, n))); assert.ok(def.skipOnSend(M.store(ctx, n, d))); const m = M.store(ctx, 0, d); m[8] = 1; assert.ok(def.skipOnSend(m)); }
  assert.equal(def.skipOnSend(M.store(ctx, 7, d)), null); assert.equal(def.skipOnSend(M.edit(ctx, d)), null); assert.equal(def.skipOnSend(M.global(ctx, D.initGlobal())), null);
  const bad = Uint8Array.from(d); bad[0] = 1; assert.ok(def.skipOnSend(M.edit(ctx, bad))); assert.ok(def.skipOnSend(Uint8Array.of(0xf0, 0x42, 0x30, 0, 1, 0x57, 0x4e, 0xf7)));
});
test('the unit\'s knobs, a selected program and dumps change the pages', () => {
  const ctx = { channel: 2, loaded: new Set(['program']) }, d = D.initProgram(); assert.equal(program.receive([0xb2, 23, 90], d, ctx)[4 + AT.LANE * 3], 90); assert.equal(program.receive([0xb1, 23, 90], d, ctx), null); assert.equal(program.receive([0xb2, 50, 90], d, ctx), null);
  assert.equal(program.receive([0xb2, 90, 9], d, ctx), null); program.receive([0xc2, 1], d, ctx); assert.ok(!ctx.loaded.has('program')); assert.deepEqual([...live.receive([0xb2, 31, 5], Uint8Array.of(64), ctx)], [5]);
  assert.deepEqual(program.receive(M.edit(ctx, d), null, ctx), d); assert.deepEqual(global.receive(M.global(ctx, D.initGlobal())), D.initGlobal());
  assert.match(def.describe(Uint8Array.of(0xb0, 92, 63)), /Mod Type: AM pitch envelope/); assert.match(def.describe(M.store(ctx, 3, d)), /program 4$/); assert.match(def.describe(Uint8Array.of(0xb0, 13, 63)), /voice 2 Velocity: 63/);
  assert.deepEqual(def.rewriteOnSend(M.edit({ channel: 0 }, d), ctx)[0], M.edit(ctx, d)); assert.equal(def.libraryItems([M.store(ctx, 3, d), M.global(ctx, D.initGlobal())]).length, 2);
});
test('the Head Library keeps the whole program', () => {
  const d = Uint8Array.from(simulate().state.programs[1]), c = JSON.parse(JSON.stringify(program.toCommon(d))); assert.deepEqual(program.fromCommon(c, null).data, d); assert.deepEqual(program.fromCommon({ kind: 'patch' }, d).data, d); assert.ok(program.fromCommon({ kind: 'patch' }, d).report.dropped.length);
});
test('names, the echo and the tempo as its manual and its program have them', () => {
  const by = (l, k) => l.find((p) => p.key === k); assert.equal(by(program.params, 'air').cc, 30); assert.equal(live.params[0].key, 'tempo'); assert.equal(live.params[0].cc, 31);
  assert.deepEqual([0, 6, 7, 64, 127].map(D.echoTicks), [0, 0, 1, 34, 72]); assert.deepEqual([0, 127].flatMap((v) => [Math.round(D.bpm(v)), Math.round(D.bpm(v, true))]), [60, 20, 601, 180]);
  const at = D.GLOBAL_PARAMS.map((p) => p.offset).sort((a, b) => a - b); assert.deepEqual(at, upTo(26).map((i) => i + 4), 'every byte after GLOB has its setting');
  assert.deepEqual(by(D.GLOBAL_PARAMS, 'cv').options.map((o) => o[0]), upTo(24)); assert.ok(!/Hold|not known/.test(JSON.stringify([program.params, D.GLOBAL_PARAMS].flat().map((p) => p.label))));
});
test('random and even hits, copies, clearing and drawn motion', () => {
  const d = D.initProgram(); d[AT.ACTIVE + 8 + 7] = 0; const n = (x, b, v) => D.hitsOf(x, b, v).length, all = randomHits(d, 1, 24, 100);
  assert.deepEqual(upTo(8).map((v) => n(all, 1, v)), [32, 28, 32, 32, 32, 32, 32, 32]); assert.equal(n(all, 0, 0), 0); assert.equal(n(randomHits(all, 1, 24, 0), 1, 3), 0);
  const e = evenHits(d, 0, 1, 48, 5, 0); assert.deepEqual(D.hitsOf(e, 0, 1).map((h) => h.tick / 48), [0, 3, 6, 9, 12]); assert.equal(n(evenHits(d, 0, 1, 48, 99), 0, 1), 14); assert.equal(n(evenHits(d, 0, 1, 48, 0), 0, 1), 0);
  assert.deepEqual(D.hitsOf(evenHits(d, 0, 1, 48, 5, 1), 0, 1).map((h) => h.tick / 48), [1, 4, 7, 10, 13]);
  e[AT.QUANTIZE + 1] = 1; const c = copyVariation(e, 0); assert.deepEqual(D.hitsOf(c, 1, 1), D.hitsOf(e, 0, 1)); assert.equal(c[AT.QUANTIZE + 9], 1); assert.equal(n(clearPart(c, 'a'), 0, 1), 0); assert.equal(n(clearPart(c, 'a'), 1, 1), 5); assert.equal(clearPart(c, 'all')[AT.ACTIVE + 15], 1);
  const m = drawMotion(d, lanesOf('depth'), 'line', 0, 127); assert.deepEqual([m[0x3025], m[0x3026], m[0x3026 + 767]], [1, 0, 127]); assert.deepEqual([...m.slice(0x3326, 0x3326 + 770)], [...d.slice(0x3326, 0x3326 + 770)]);
  assert.equal(lanesOf('Envelope').length, 8); assert.ok(drawMotion(d, lanesOf('mod'), 'sine', 0, 127, 3).slice(0x362a, 0x392a).every((x) => [0, 63, 127].includes(x))); assert.equal(clearPart(m, 'motion')[0x3025], 0);
  d[4 + AT.LANE * 2] = 99; assert.ok(upTo(8).every((v) => sameVoices(d, 2, 'Both')[4 + AT.LANE * v] === 99)); for (const x of [all, e, c, m]) assert.ok(D.isProgram(x));
});
test('every button changes the page and the unit; the .phase8 file is the program as it is', async () => {
  const { sim, api, g } = connect(); g.objectData.program = Uint8Array.from(sim.state.edit); Object.defineProperty(api, 'data', { get: () => g.objectData.program });
  let asked = 0; api.form = async (_t, fields) => { asked++; return Object.fromEntries(fields.map((f) => [f.key, f.type === 'number' ? 900 : f.value])); };
  for (const a of T.TOOLS.actions.filter((x) => /\.\.\.$/.test(x.label) && !/file/.test(x.label))) { await a.run(api); await new Promise((r) => setTimeout(r)); assert.ok(D.isProgram(g.objectData.program), a.label); assert.deepEqual(sim.state.edit, taken(g.objectData.program), a.label); }
  assert.equal(asked, 5); const d = Uint8Array.from(sim.state.programs[1]), [f] = T.TOOLS.files; assert.deepEqual(readProgramFile(d), d); assert.deepEqual(readProgramFile(M.store({ channel: 3 }, 2, d)), d); assert.equal(readProgramFile(d.slice(1)), null);
  assert.deepEqual(f.identify(d, 'x.phase8').name, 'x'); assert.equal(f.identify(Uint8Array.of(1, 2)), null); assert.deepEqual(f.patches(d)[0].data, d); f.actions[0].run({ ...api, g }, { name: 'x', bytes: d }); await new Promise((r) => setTimeout(r)); assert.deepEqual(sim.state.edit, taken(d));
});
