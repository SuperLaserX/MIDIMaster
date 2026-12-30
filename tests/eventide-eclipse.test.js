// The Eventide Eclipse editor without its OS: texts, values, files, the demo unit. Against its own OS: eventide-eclipse-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { isUnit, says, msg, imageOf } from '../js/devices/defs/eventide-eclipse.js';
import * as T from '../js/devices/defs/eventide-eclipse-text.js';
import { bytesIn, inflate, programsIn, mapsIn } from '../js/devices/defs/eventide-eclipse-file.js';
import { deflateSync } from 'node:zlib';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { program: P, setup: S, map: M, STARTS, stateOf } = def._test, ctx = (data = {}) => ({ deviceId: 1, names: {}, data }), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const param = (k) => P.params.find((p) => p.key === k), put = (d, k, v) => writeParam(d, param(k), v), shown = (d, b, label) => P.params.find((p) => p.block === b && view(p, d).label === label);
function rig() {
  const sim = def.simulate(), on = new Set(), sent = [], g = { objectData: {}, def, transport: { on: (_, f) => (on.add(f), () => on.delete(f)) } }; g.ctx = { deviceId: 1, names: {}, get data() { return g.objectData; } };
  g.client = { send: async (b) => { sent.push(b); assert.equal(def.skipOnSend(b), null, says(b)); for (const r of sim.handle(b)) { if (g.objectData.program) P.receive(r, g.objectData.program, g.ctx); for (const f of [...on]) f(r); } } };
  return { sim, g, sent, run: async (l) => { for (const b of [l].flat()) await g.client.send(b); }, api: { g, get ctx() { return g.ctx; }, toast() {} } };
}

test('Eclipse: every algorithm shows its settings, keeps them and gives the same text back', () => {
  let n = 0, seen = 0;
  for (const [alg] of param('alg_a').options) {
    n++; const d = STARTS.through[1](); put(d, 'alg_a', alg); const was = T.textIn(d);
    for (const p of P.params.filter((q) => q.block === 'a')) { const v = view(p, d); if (v.hidden) continue; seen++; const x = readParam(d, v), t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${alg} ${v.label} ${t}`); if (v.options) assert.ok(v.options.some(([y]) => y === x)); writeParam(d, v, x); assert.equal(T.textIn(d), was, `${alg} ${v.label}`); if (v.parse) assert.equal(v.parse(t), x, `${alg} ${v.label} ${t}`); }
    for (const p of P.params.filter((q) => q.block === 'a')) { const v = view(p, d); if (!v.hidden) writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max); } const back = T.dataOf(T.textIn(d)); assert.deepEqual(back, d);
  }
  assert.equal(n, 111); assert.ok(seen > 2500, String(seen));
});

test('Eclipse: notes, masters and the tempo move what belongs to them', () => {
  const d = STARTS.through[1](); put(d, 'alg_a', 138); const p = () => T.parse(d), val = (n) => T.valueOf(p(), 'a', T.algOf(p(), 'a').byName.get(n));
  const note = shown(d, 'a', 'Delay note 1'), at = view(note, d).options.find(([, t]) => t === '1/8 note')[0]; writeParam(d, note, at); assert.equal(Math.round(val('dly1')), 250); put(d, 'tempo', 60); assert.equal(Math.round(val('dly1')), 500);
  put(d, 'tempo', 9999); assert.equal(p().tempo, 300);
});

test('Eclipse: connections stay in their places, and go with a setting that a new algorithm does not have', () => {
  const d = STARTS.through[1](); put(d, 'alg_a', 112); const to = (label) => view(param('link0_to'), d).options.find(([, t]) => t === label)[0];
  put(d, 'link0_to', to('Modulator: Rate (LFO 1)')); put(d, 'link2_to', to('A: Feedback 1')); put(d, 'link2_from', 36); put(d, 'link2_type', 4); put(d, 'link2_amount', 1000); put(d, 'link2_max', 5000);
  assert.match(T.textIn(d), /a:fb1=\*lfo#1\|C4\/10\|50/); assert.equal(formatParam(view(param('link0_to'), d), readParam(d, param('link0_to'))), 'Modulator: Rate (LFO 1)'); assert.equal(readParam(d, param('link1_to')), 0); assert.equal(readParam(d, param('link2_max')), 5000);
  put(d, 'hot0', view(param('hot0'), d).options.find(([, t]) => t === 'A: Feedback 1')[0]); assert.equal(T.parse(d).hot[0], 'a:fb1'); put(d, 'alg_a', 100); assert.equal(readParam(d, param('link2_to')), 0); assert.equal(T.parse(d).hot[0], T.NO_KEY); assert.notEqual(readParam(d, param('link0_to')), 0);
});

test('Eclipse: packed texts, files, damaged files', () => {
  for (const t of ['a', 'abcabcabc'.repeat(300), Array.from({ length: 3000 }, (_, i) => String.fromCharCode(32 + ((i * i) % 90))).join('')]) for (const level of [0, 1, 9]) assert.equal(inflate(deflateSync(Buffer.from(t), { level }), 0), t);
  const sim = def.simulate(), file = sim.handle(msg(ctx(), 0x10))[0], l = programsIn(file); assert.deepEqual(l.map(([n]) => n), [1, 2, 3, 4]); assert.equal(P.name(T.dataOf(l[1][1])), 'Echo');
  assert.equal(def.recognise(file), true); assert.deepEqual(def.libraryItems([file], ctx()).map((x) => x.name), ['Through', 'Echo', 'Hall', 'Echo and hall']); assert.equal(def.skipOnSend(file), null);
  const bad = Uint8Array.from(file); bad[200] ^= 1; assert.equal(bytesIn(bad), null); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(imageOf([]).length, 0xd000);
  const maps = sim.handle(msg(ctx(), 0x07))[0]; assert.equal(mapsIn(maps).places[5], 105); assert.match(def.skipOnSend(maps), /switched off/);
});

test('Eclipse: what could clear the memory or end the connection is never sent', () => {
  for (const k of ['10010022 1', '10010023 1', '10010025 1', '40010031 1', '40010044 1', '40010049 1', '40050120 1', '40050121 1', '10010011 0', '10010017 5']) assert.ok(def.skipOnSend(msg(ctx(), 0x2d, k)), k);
  for (const c of [0x01, 0x05, 0x06, 0x0f, 0x11, 0x13, 0x15, 0x1b, 0x1c, 0x1d, 0x1f, 0x20, 0x21, 0x39, 0x3a]) assert.ok(def.skipOnSend(msg(ctx(), c, '1')), String(c));
  for (const k of ['40050007 1', '40050001 1', '10010011 1', '10010018 1', '40010030 2']) assert.equal(def.skipOnSend(msg(ctx(), 0x2d, k)), null, k); assert.equal(def.skipOnSend([0xf0, 0x41, 0xf7]), null);
  const d = S.init(); for (const b of S.sendAll.build(d, ctx())) { assert.equal(def.skipOnSend(b), null); assert.ok(!/^10010017/.test(says(b))); } assert.equal(view(S.params.find((p) => p.unitKey === '10010011'), d).options.some(([v]) => v === 0), false);
});

test('Eclipse: the demo unit reads, edits, stores, loads and names', async () => {
  const { sim, g, api, run, sent } = rig(), d = await P.fetch(api); g.objectData.program = d; assert.equal(P.name(d), 'Echo and hall'); assert.notEqual(stateOf(g.objectData).slot, undefined);
  await run(P.sendAll.build(d, g.ctx)); assert.ok(['2', '4'].includes(stateOf(g.objectData).slot)); const fb = shown(d, 'a', 'Feedback'); writeParam(d, view(fb, d), 55); sent.length = 0; await run(P.sendParam(fb, 55, d, g.ctx)); assert.equal(sent.length, 1); assert.match(says(sent[0]), /^[24]\w{6} 55$/); assert.deepEqual(await P.fetch(api), d);
  for (const [k, v] of [['routing', 1], ['tempo', 90], ['a_mix1', 40], ['b_level2', -123]]) { put(d, k, v); await run(P.sendParam(param(k), v, d, g.ctx)); } put(d, 'alg_a', 244); await run(P.sendParam(param('alg_a'), 244, d, g.ctx)); assert.deepEqual(await P.fetch(api), d);
  assert.equal(P.sendParam(param('src_1'), 1, d, g.ctx), null); P.setName(d, 'A name of more than 15'); assert.equal(P.name(d), 'A name of more'); await run(P.slots.store(0, 9, g.ctx, d)); assert.equal(await P.slots.stored(api, 0, 9, d), true); assert.deepEqual(P.slots.store(0, 0, g.ctx, d), []); assert.deepEqual(P.slots.store(1, 5, g.ctx, d), []); assert.equal(P.slots.writable(1), false);
  const names = new Map(); await P.slots.scanBank(api, 0, (i, t) => names.set(i, t)); assert.equal(names.get(9), 'A name of more'); assert.match(P.slots.storeQuestion(0, 9, g.ctx), /It holds "A name of more"/); assert.equal(P.name(await P.slots.fetch(api, 1, 1)), P.name(sim.state.memory.get(101))); await assert.rejects(P.slots.fetch(api, 0, 77), /no program 77/); await run(P.slots.recall(0, 2, g.ctx)); assert.equal(P.name(await P.fetch(api)), 'Echo');
});

test('Eclipse: setup and MIDI maps there and back', async () => {
  const { g, api, run } = rig(), d = await S.fetch(api); assert.deepEqual(d, S.init()); g.objectData.setup = d;
  for (const p of S.params) { const v = view(p, d); if (!v.hidden && !v.readOnly) writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max); } await run(S.sendAll.build(d, g.ctx)); const back = await S.fetch(api);
  for (const p of S.params) { const v = view(p, d); if (!v.hidden) assert.equal(readParam(back, p), readParam(d, p), `${p.group} ${v.label}`); }
  const cut = (u) => { const out = []; let part = []; for (const x of u) { if (x === 0xf0) part = []; part.push(x); if (x === 0xf7) out.push(Uint8Array.from(part)); } return out; }; assert.deepEqual(cut(S.toSyx(d, g.ctx)).length, S.sendAll.build(d, g.ctx).length); assert.ok(S.fromSyx(cut(S.toSyx(d, g.ctx))));
  const m = await M.fetch(api); g.objectData.map = m; const q = (k) => M.params.find((p) => p.key === k); writeParam(m, q('m133'), 42); await run(M.sendParam(q('m133'), 42, m, g.ctx)); assert.equal(m[0], 0); assert.deepEqual(await M.fetch(api), m); writeParam(m, q('used'), 2); await run(M.sendParam(q('used'), 2, m, g.ctx)); assert.deepEqual(await M.fetch(api), m); assert.deepEqual(M.fromSyx(cut(M.toSyx(m, g.ctx))), m);
  for (const s of def.fullDump) { let got = null; g.transport.on('', (b) => { got = b; }); await run(s.bytes(g.ctx)); assert.ok(isUnit(got) && s.accept(got), s.label); }
});

test('Eclipse: a file of all programs is sent only after a backup', async () => {
  const { sim, g, api } = rig(), kept = []; g.host = { library: { put: async (e) => { kept.push(e); } } }; const file = sim.handle(msg(ctx(), 0x10))[0];
  assert.equal(await def.beforeWrite(api, [file]), true); assert.equal(kept.length, 1); assert.equal(programsIn(kept[0].bytes).length, 4); assert.equal(await def.beforeWrite(api, [msg(ctx(), 0x35)]), true); assert.equal(kept.length, 1);
});

test('Eclipse: other effects become its algorithms, its own programs stay exact', () => {
  const c = (effects) => P.fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects }), both = c({ delay: { type: 'DELAY', level: 0.3, ms: 400, feedback: 0.5 }, reverb: { type: 'HALL', level: 0.4, seconds: 3, preDelayMs: 20 } }), x = P.toCommon(both.data);
  assert.ok(Math.abs(x.effects.delay.ms - 400) < 2 && Math.abs(x.effects.reverb.seconds - 3) < 0.1 && x.effects.delay.level === 0.3); assert.equal(x.name, 'From afar'); assert.deepEqual(P.fromCommon(x).data, both.data);
  assert.equal(P.toCommon(c({ modulation: { type: 'FLANGER', level: 1 } }).data).effects.modulation.type, 'FLANGER'); assert.ok(c({}).report.dropped.length);
});

test('Eclipse: a program that the unit has no room for is not made and not sent', () => {
  const d = STARTS.through[1](); put(d, 'alg_a', 245); put(d, 'alg_b', 281); for (const p of P.params.filter((q) => q.block)) { const v = view(p, d); if (!v.hidden) writeParam(d, v, v.options ? v.options.at(-1)[0] : v.max); }
  const size = T.unitSize(T.parse(d)); assert.ok(size > 1900 && size <= T.LIMIT, String(size)); assert.equal(def.skipOnSend(P.sendAll.build(d, ctx())[0]), null);
  const p = structuredClone(T.parse(d)); for (const b of ['a', 'b']) for (const c of T.algOf(p, b).controls) p[b].values.set(c.name, c.max === c.start ? c.min : c.max); const big = T.write(new Uint8Array(T.SIZE), p);
  assert.ok(T.unitSize(p) > T.LIMIT); assert.deepEqual(P.sendAll.build(big, ctx()), []); assert.deepEqual(P.slots.store(0, 5, ctx(), big), []); assert.match(def.skipOnSend(msg(ctx(), 0x36, T.textIn(big))), /too many/);
});
