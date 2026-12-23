// Nord Lead 3 / Rack 3: layout, messages, stores through the simulator, translators, texts. The unit's own OS is run in
// tests/clavia-nordlead3-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordlead3.js';
import * as D from '../js/devices/defs/clavia-nordlead3-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const O = def.objects[0], P = def.objects[1];
const UNUSED = [38, 39, 93, 99]; // the OS never reads them (docs/devices/clavia-nordlead3.md)
function open(sim = def.simulate()) {
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set() }, errors = [], log = [];
  let inbox = [];
  const put = (m) => { log.push(m); inbox.push(...(sim.handle(m) || [])); };
  const api = {
    ctx, toast: (t) => errors.push(t),
    send: (out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) put(Array.from(m)); },
    request: async (b, match, decode) => { inbox = []; put(Array.from(b)); const r = inbox.find(match); if (!r) throw new Error('No reply from the unit within 10 ms'); return decode(r); },
  };
  return { api, ctx, sim, errors, log };
}
async function connect() {
  const u = open(); await def.connectTasks[0].run(u.api);
  u.ctx.data.performance = await u.api.request(P.request(u.ctx), P.match, P.decode); u.ctx.loaded.add('performance'); u.log.length = 0; return u;
}
const idle = () => new Promise((r) => setTimeout(r, 15));

test('every field has a control but the ones the OS never uses; groups, sections and ranges fit', () => {
  for (const o of [O, P]) {
    const seen = new Set(o.params.map((p) => p.offset)), groups = new Set(o.layout.map((l) => l.group)), sections = new Set(o.sections.map((s) => s.key));
    const bases = o === O ? [0] : [0, 1, 2, 3].map((s) => D.PERF_SOUND + s * D.SIZE);
    for (const b of bases) for (let i = 0; i < D.NAME; i++) if (!UNUSED.includes(i) && !(i > D.NOTES + 14 && i < D.CATEGORY)) assert.ok(seen.has(b + i), `${o.key} field ${i}`);
    if (o === P) for (let i = 0; i < 40; i++) if (i !== 37 && !(i >= 26 && i < 36)) assert.ok(seen.has(i), `performance byte ${i}`);
    assert.equal(o.init().length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const d = o.init();
    for (const p of o.params) { assert.ok(groups.has(p.group), p.group); assert.ok(sections.has(p.section), p.section); const { min, max } = paramRange(p), v = readParam(d, p); assert.ok(v >= min && v <= max, `${p.key} ${v}`); assert.equal(typeof formatParam(p, v, d), 'string'); }
    for (const p of o.params) for (const v of [paramRange(p).min, paramRange(p).max]) { const x = o.init(); writeParam(x, p, v); assert.equal(readParam(x, p), v, p.key); }
  }
});

test('messages: byte form, sum, live edits by controller only where they reach one slot', async () => {
  const u = await connect(), d = O.init();
  const m = O.sendAll.build(d, u.ctx);
  assert.equal(m.length, 261); assert.deepEqual(m.slice(0, 7), [0xf0, 0x33, 0x7f, 9, 0x20, 0, 0]); assert.ok(m.slice(1, -1).every((x) => x < 128));
  assert.deepEqual(O.fromSyx([m]), D.clean(d)); assert.equal(P.sendAll.build(P.init(), u.ctx).length, 1024);
  const set = (k, v) => { const p = O.params.find((x) => x.key === k); writeParam(d, p, v); return O.sendParam(p, v, d, u.ctx); };
  assert.deepEqual(set('freq1', 33), [0xb0, 74, 33]); assert.deepEqual(set('wave1', 5), [0xb0, 30, 127]); assert.deepEqual(set('filterMode', 1), [0xb0, 44, 70]);
  assert.deepEqual(set('multiType', 5), [0xb0, 44, 127]); assert.equal(set('freq1Wheel', -5).length, 261); assert.equal(set('mask3', 0).length, 261); assert.equal(set('arpDir', 2).length, 261);
  assert.equal(D.nameAt(u.ctx.data.performance, D.PERF_SOUND + D.NAME), 'Init', 'the Performance page follows');
  u.ctx.data.performance[3] = 0;
  assert.equal(set('freq1', 34).length, 261, 'a shared channel would change both slots');
  u.ctx.data.performance[3] = 1;
  const got = O.receive([0xb0, 30, 0], d, u.ctx); assert.equal(got[52], 0); assert.equal(O.receive([0xb1, 30, 0], d, u.ctx), null);
});

test('stores are read back, and said not to be there when the unit ignored them', async () => {
  const u = await connect(), d = D.withName(O.init(), D.NAME, 'Mine');
  u.api.send(O.slots.store(5, 9, u.ctx, d)); await idle();
  assert.match(u.errors.join(), /6:10 was not stored/);
  await assert.rejects(O.slots.fetch(u.api, 5, 9), /6:10 is empty/); assert.equal(await O.slots.fetchName(u.api, 5, 9), '(empty)');
  u.errors.length = 0; u.sim.state.receive = 'program';
  u.api.send(O.slots.store(5, 9, u.ctx, d)); await idle();
  assert.deepEqual(u.errors, []); assert.deepEqual(await O.slots.fetch(u.api, 5, 9), D.clean(d)); assert.equal(await O.slots.fetchName(u.api, 5, 9), 'Mine');
  u.sim.state.receive = 'performance'; const p = D.withName(P.init(), D.PERF_NAME, 'Both');
  u.api.send(P.slots.store(1, 3, u.ctx, p)); await idle(); assert.deepEqual(u.errors, []); assert.deepEqual(await P.slots.fetch(u.api, 1, 3), D.cleanPerf(p));
  // Keep in memory: program change, sound, two presses on the unit, read back
  u.api.form = async () => ({ n: String(4 * 128 + 7) }); u.api.data = d; u.log.length = 0;
  u.api.confirm = async (_t, text) => { assert.match(text, /5:8 \(it holds nothing/); u.sim.state.programs.set('4:7', u.sim.state.perf.slice(D.PERF_SOUND, D.PERF_SOUND + D.SIZE)); return true; };
  await O.actions[0].run(u.api); assert.match(u.errors.pop(), /5:8 holds "Mine" now/);
  assert.ok(u.log.some((m) => m.join() === '176,32,4') && u.log.some((m) => m.join() === '192,7'));
  u.api.confirm = async () => true; u.api.form = async () => ({ n: '640' }); await O.actions[0].run(u.api); assert.match(u.errors.pop(), /does not hold/);
});

test('files: older versions, questions, a complete dump with its empty places', async () => {
  const u = await connect(), m = D.encodeProgram(1, 0x21, 3, 4, O.init());
  assert.match(def.describe(m), /program 4:5/); assert.match(def.sendQuestion([m]).text, /Bank:4/);
  assert.match(def.sendQuestion([m, D.encodePerf(1, 0x29, 0, 0, P.init())]).text, /one kind/); assert.equal(def.sendQuestion([D.encodeProgram(1, 0x20, 0, 0, O.init())]), null);
  const old = m.slice(); old[40] = 101; assert.throws(() => O.fromSyx([old]), /before 1.02/); assert.deepEqual(def.libraryItems([old]), []); assert.ok(def.recognise(old));
  assert.equal(D.categoryFrom(3, 104), 9); assert.equal(D.categoryFrom(3, 118), 3);
  const got = []; let empty = 0;
  for (const s of def.fullDump) { const r = u.sim.handle(s.bytes(u.ctx)).filter(s.accept); if (r.length) got.push(...r); else { empty++; assert.ok(s.silentOk); } assert.ok(s.entry || s.label === 'Slots now'); }
  assert.equal(got.length, 1 + 512 + 128); assert.equal(empty, 512 + 128);
  const items = def.libraryItems(got); assert.equal(items.length, got.length); assert.ok(items.every((x) => x.name && x.data.length === def.objects.find((o) => o.key === x.object).size));
  assert.ok(def.gapAfter(m) >= 800 && def.gapAfter(D.encodePerf(1, 0x28, 0, 0, P.init())) >= 600);
});

test('translators: exact for its own sounds, close through the shared model', () => {
  const d = O.init(); d[52] = 1; d[0] = 40; d[54] = 0; d[1] = 71; d[2] = 70; d[4] = 60; d[23] = 80; d[24] = 33; d[22] = 50; d[77] = 1; d[60] = 5; d[7] = 40; d[6] = 90; d[58] = 5; d[5] = 70; d[D.MORPH + 2 * 26 + 22] = 206; d[D.CATEGORY] = 7;
  const c = O.toCommon(d); assert.deepEqual(O.fromCommon(c, O.init()).data, D.clean(d)); assert.equal(O.category(d), 'hard-lead');
  delete c.extra; const t = O.fromCommon(c, O.init()).data;
  for (const i of [0, 1, 2, 4, 5, 6, 7, 10, 13, 14, 18, 22, 23, 24, 52, 54, 58, 60, 73, 74, 77, 91, D.MORPH + 74]) assert.ok(Math.abs(t[i] - d[i]) <= (i === 60 ? 2 : 1), `field ${i}: ${d[i]} -> ${t[i]}`);
  const p = P.init(); p.set(d, D.PERF_SOUND + D.SIZE); p[0] = 2; assert.deepEqual(P.fromCommon(P.toCommon(p), P.init()).data, D.cleanPerf(p)); assert.equal(P.toCommon(p).filter.cutoff, 80 / 127);
  const f = O.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'saw' }, { wave: 'noise' }, { wave: 'sine' }], filter: { type: 'lpf', slope: 12, cutoff: 0.5 }, effects: { delay: { level: 0.5 } } }, O.init());
  assert.equal(f.data[74], 1); assert.match(f.report.dropped.join(), /delay/); assert.match(f.report.dropped.join(), /beyond two/);
});
