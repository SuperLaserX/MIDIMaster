// Roland RSP-550: messages of the manual, the 39 algorithms, every setting once, control assign, system, slots, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-rsp550.js';
import { ALGOS } from '../js/devices/defs/roland-rsp550-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0 }, [patch, system] = def.objects, T = def._test, p = (k) => patch.params.find((x) => x.key === k), with_ = (n) => { const d = patch.init(); writeParam(d, p('algorithm'), n); return d; };
const apiOf = (unit, more = {}) => ({ ctx, g: { demo: true, entry: { id: 'x' }, host: { library: { put: async () => {} } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true, send: async (m) => unit.handle(m),
  request: async (b, ok, get) => { for (const r of unit.handle(b)) if (ok(r)) return get(r); throw new Error('No reply'); }, ...more });
test('addresses as in the manual', () => {
  assert.deepEqual(T.ask(ctx, -1).slice(0, 11), [0xf0, 0x41, 0, 0x38, 0x11, 2, 0, 0, 0, 0, 97]); assert.deepEqual(T.ask(ctx, 127).slice(5, 8), [3, 127, 0]); assert.deepEqual(T.ask(ctx, 159).slice(5, 8), [4, 31, 0]);
  assert.deepEqual(patch.sendAll.build(patch.init(), ctx).at(-1).slice(0, 9), [0xf0, 0x41, 0, 0x38, 0x12, 2, 0, 0x60, 0]); for (let s = -1; s < 160; s++) assert.equal(T.parse(T.ask(ctx, s)).slot, s);
});
test('algorithms: numbers 1-39 once, settings of the manual at their bytes', () => {
  assert.deepEqual(ALGOS.map((a) => a.n).sort((a, b) => a - b), Array.from({ length: 39 }, (_, i) => i + 1));
  const at = (n, k) => p(`a${n}_${k}`), is = (n, k, group, label, min, max) => { const x = at(n, k); assert.deepEqual([x.group, x.label, x.min ?? 0, x.max ?? x.options.length - 1], [group, label, min, max]); };
  is(24, 14, 'Reverb', 'Time', 1, 247); is(24, 21, 'Reverb', 'Early pre delay', 0, 450); is(16, 9, 'Gate reverb', 'Gate time', 10, 600); is(31, 36, 'Tap 8', 'Time', 1, 2700); is(32, 26, 'Feedback', 'HPF', 0, 12); is(33, 4, 'Delay', 'Tempo', 46, 280);
  is(14, 28, 'High band', 'Level', 0, 100); is(22, 33, 'Pitch 4', 'Feedback', 0, 120); is(9, 45, 'Reverb', 'Level', 0, 100); is(37, 29, 'Delay', 'Time', 1, 620); is(38, 46, 'Delay', 'Cross mix', 0, 100); is(39, 14, 'Rotary', 'Mix balance', 10, 90); for (const a of ALGOS) is(a.n, 50, 'Output', 'Total level', 0, 100);
  const d = with_(24); writeParam(d, p('a24_14'), 200); assert.deepEqual([d[0x21], d[0x22]], [72, 1]); // low part first
  writeParam(d, p('c0min'), 200); assert.deepEqual([d[0x49], d[0x4a]], [1, 72]); // high part first
  const t = with_(31); for (const [k, v] of [['a31_on7', 1], ['a31_on8', 0]]) writeParam(t, p(k), v); assert.equal(t[0x12], 1); assert.equal(with_(24)[0x13] & 1, 1);
});
test('every setting of every algorithm reaches the unit', () => {
  for (const x of patch.params) {
    if (x.key === 'algorithm') continue; const n = x.algo ?? (x.key === 'tempo' ? 33 : 7), unit = def.simulate(), start = with_(n); if (/^c\d/.test(x.key)) for (const k of [0, 1, 2, 3]) writeParam(start, p(`c${k}to`), 1); unit.state.edit = Uint8Array.from(start);
    assert.ok(!x.dynamic?.(start)?.hidden, x.key); const q = { ...x, ...(x.dynamic?.(start) ?? {}) };
    for (const v of q.options ? q.options.map((o) => o[0]) : [q.min, q.max]) { const d = Uint8Array.from(start); writeParam(d, x, v); assert.equal(readParam(d, x), v, x.key); for (const m of x.send(v, ctx, d)) unit.handle(m); assert.deepEqual(unit.state.edit, d, x.key); }
    if (q.format && q.parse) for (let v = q.min; v <= q.max; v++) assert.equal(q.parse(q.format(v)), v, `${x.key} ${v}`);
  }
});
test('another algorithm starts with its settings; control targets have their own range', () => {
  for (const a of ALGOS) {
    const d = with_(a.n); assert.equal(d[0x11], a.n); assert.equal(d[0x60], 0); for (const s of a.settings) { const v = readParam(d, p(`a${a.n}_${s.par}`)), top = s.view.options ? s.view.options.length - 1 : s.view.max; assert.ok(v >= (s.view.min ?? 0) && v <= top, `${a.name} ${s.label} ${v}`); }
    for (const [i, t] of (a.targets ?? []).entries()) { writeParam(d, p('c2to'), i); assert.equal(d[0x47 + 13], i); const min = p('c2min').dynamic(d); assert.equal(min.label === 'Switch', t.onOff); }
  }
  const d = with_(8); writeParam(d, p('c0to'), 6); const v = p('c0min').dynamic(d); assert.equal(v.max, 4800); assert.equal(v.format(2500), '+100');
  assert.equal(p('c0src').options.length, 94); assert.equal(p('c0src').options[93][1], 'CC 120'); assert.equal(p('c0src').options[37][1], 'CC 64');
});
test('programs: reading, storing with a copy, back again', async () => {
  const unit = def.simulate(), api = apiOf(unit), s = patch.slots, old = Uint8Array.from(unit.state.mem[130]); assert.deepEqual(await s.fetch(api, 1, 50), old); assert.equal(await s.fetchName(api, 1, 50), 'Demo 131');
  const mine = patch.init(), msgs = s.store(1, 50, ctx, mine); assert.equal(await def.beforeWrite(api, msgs, {}), true); for (const m of msgs) unit.handle(m); assert.equal(await s.stored(api, 1, 50, mine), true); await patch.actions[1].run(api); assert.deepEqual(unit.state.mem[130], old);
});
test('system: read, send, map, dump', async () => {
  const unit = def.simulate(), api = apiOf(unit), d = await system.fetch(api); writeParam(d, system.params.find((x) => x.key === 'map9'), 198); assert.deepEqual([d[23], d[24]], [1, 70]);
  await system.actions[0].run({ ...api, data: d }); assert.deepEqual(unit.state.system, d); unit.handle([0xc0, 9]); assert.equal(T.algorithm(unit.state.edit).name, 'Reverb / Reverb / Delay');
  unit.state.load = false; await assert.rejects(system.actions[0].run({ ...api, data: system.init() })); assert.deepEqual(unit.state.system, d);
  for (const step of def.fullDump) { const [r] = unit.handle(step.bytes(ctx)); assert.ok(step.accept(r), step.label); assert.ok(def.recognise(r)); assert.ok(def.describe(r)); }
  const all = def.fullDump.slice(-3).flatMap((x) => unit.handle(x.bytes(ctx))), items = def.libraryItems(all); assert.equal(items.length, 1); assert.deepEqual(items[0].data, d);
});
test('translator', () => {
  const unit = def.simulate(); for (let i = 0; i < 39; i++) { const d = unit.state.mem[i], c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const back = patch.fromCommon({ ...c, extra: undefined }).data; assert.equal(patch.name(back), `Demo ${i + 1}`); assert.ok(ALGOS.some((a) => a.n === back[0x11])); patch.toCommon(back); }
  const x = patch.fromCommon({ name: 'A', effects: { delay: { type: 'Delay', ms: 500, level: 0.5, feedback: 0.3 }, reverb: { type: 'Hall', seconds: 2, level: 0.4 } } }).data, e = patch.toCommon(x).effects; assert.equal(e.delay.ms, 500); assert.ok(Math.abs(e.reverb.seconds - 2) < 0.1); assert.deepEqual(Object.keys(e).sort(), ['delay', 'reverb']);
});
