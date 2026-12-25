// Roland SP-606 (js/devices/defs/roland-sp-606.js): the definition, the controllers both ways, the demo unit and the translator.
// tests/roland-sp-606-emu.test.js checks the same against the unit's own operating system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import def, { heldValue } from '../js/devices/defs/roland-sp-606.js';

const { TYPES, VIEW, T, firstOf } = def._test, o = def.objects[0], P = (k) => T.by.get(k), get = (d, k) => readParam(d, P(k)), upTo = (n) => Array.from({ length: n }, (_, i) => i), ctx = { channel: 3 };
/** As the page does it: written, sent, then the follow-up of the parameter. */
const change = (d, k, v) => { const p = P(k); writeParam(d, p, v); const out = o.sendParam(p, v, d, ctx); p.after?.(d, v, ctx); return Array.isArray(out[0]) ? out : [out]; };
const page = (d) => o.params.map((p) => get(d, p.key));

test('45 types, each with three controls that have a text for every value', () => {
  assert.equal(TYPES.length, 45); assert.equal(o.params.length, 10); assert.equal(new Set(o.params.map((p) => p.cc)).size, 10);
  VIEW.forEach((ctrls, type) => ctrls.forEach((v, i) => {
    assert.ok(v.label && v.help, `${type + 1} CTRL ${i + 1}`);
    if (v.options) { assert.ok(v.options.some(([x]) => x === firstOf(type, i + 1)), `${type + 1} ${v.label}: the first value is an entry`); for (const x of upTo(128)) assert.ok(v.options.some(([y]) => y === heldValue(type, i + 1, x))); for (const [x] of v.options) assert.equal(heldValue(type, i + 1, x), x); }
    else for (const x of upTo(128)) { const p = { ...P('ctrl11'), ...v }; assert.equal(p.parse ? p.parse(formatParam(p, x)) : Number(formatParam(p, x)), x, `${type + 1} ${v.label} ${x}`); }
  }));
  for (const p of o.params) { const { min, max } = paramRange(p); assert.ok(min === 0 && max <= 127); }
  assert.equal(deviceFamily({ id: 'roland-sp-606', maker: 'Roland', type: 'smp' })?.key ?? deviceFamily({ id: 'roland-sp-606', maker: 'Roland', type: 'smp' }), 'groovebox');
});

test('a type goes out with the first values of its controls, and the page and the unit agree', () => {
  const sim = def.simulate({ channel: 3 }), d = T.init({ on1: 0, on2: 0 }), same = () => { for (const n of [1, 2]) assert.deepEqual([sim.state.fx[n].type, ...sim.state.ctrl(n), sim.state.fx[n].on], ['type', 'ctrl1', 'ctrl2', 'ctrl3', 'on'].map((k) => get(d, k === 'type' || k === 'on' ? `${k}${n}` : `ctrl${n}${k.at(-1)}`))); };
  same();
  const go = (k, v) => { const out = change(d, k, v); out.forEach((m) => { assert.equal(m[0], 0xb3); sim.handle(m); }); same(); return out; };
  assert.deepEqual(go('type1', 2), [[0xb3, 12, 2], [0xb3, 13, 90], [0xb3, 14, 64], [0xb3, 15, 64]]);
  go('ctrl12', 100); go('type1', 5); go('type1', 2); assert.equal(get(d, 'ctrl12'), 64); // the unit kept 100 and gets the 64 of the page
  assert.deepEqual(go('on2', 0), [[0xb3, 25, 0]]); go('type2', 44); go('ctrl23', 7);
  for (const m of o.sendAll.build(T.init(), ctx)) sim.handle(m); assert.deepEqual([sim.state.fx[1].type, sim.state.ctrl(1), sim.state.fx[2].on], [0, [127, 0, 0], 1]);
  assert.equal(o.sendAll.memory, false); assert.ok(def.gapAfter([0xb3, 12, 1]) > 0 && def.gapAfter([0xb0, 20, 1]) > 0); assert.equal(def.gapAfter([0xb3, 13, 1]), 0);
  // a whole new sound in place of another one: the values of the new one, whatever the type starts with
  const next = T.init({ type1: 2, ctrl11: 11, ctrl12: 12, ctrl13: 13 }); assert.deepEqual(o.sendParam(P('type1'), 2, next, ctx, null).map((m) => m[2]), [2, 11, 12, 13]);
});

test('the knobs of the unit move the page', () => {
  let d = o.init(); const take = (...m) => { const r = o.receive([0xb3, ...m], d, ctx); if (r) d = r; return !!r; };
  assert.ok(take(13, 20)); assert.equal(get(d, 'ctrl11'), 20); assert.ok(!take(13, 20)); assert.equal(o.receive([0xb4, 13, 21], d, ctx), null);
  assert.ok(take(20, 99)); assert.deepEqual([get(d, 'type2'), get(d, 'ctrl21')], [44, 35]); assert.ok(take(24, 63)); assert.ok(!take(24, 0)); assert.equal(get(d, 'on1'), 0);
  assert.ok(take(12, 32)); assert.ok(!take(14, 63)); assert.ok(take(14, 64)); assert.equal(formatParam({ ...P('ctrl12'), ...P('ctrl12').dynamic(d) }, get(d, 'ctrl12')), 'DUCK');
  assert.ok(!take(16, 5)); assert.equal(o.receive([0x93, 13, 5], d, ctx), null);
});

test('messages by name', () => {
  assert.deepEqual([[0xb0, 12, 2], [0xb0, 22, 5], [0xb0, 25, 127], [0xb0, 16, 9], [0x90, 35, 100], [0x90, 98, 0], [0x90, 99, 5], [0xb0, 7, 1]].map(def.describe),
    ['SP-606 MFX1 Type: 3 DELAY', 'SP-606 MFX2 CTRL 2: 5', 'SP-606 MFX2 switch: ON', 'SP-606 D BEAM: 9', 'SP-606 pad 1, bank 1 of the 4 banks on this channel, on', 'SP-606 pad 16, bank 4 of the 4 banks on this channel, off', null, null]);
});

test('translator and generator', () => {
  const d = T.init({ type1: 22, ctrl11: 9, ctrl12: 40, ctrl13: 80, type2: 1, ctrl21: 50, ctrl22: 127, ctrl23: 64 }), c = o.toCommon(d); assert.ok(generatorOf(o)); assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  assert.equal(c.kind, 'effect'); assert.deepEqual([c.effects.chorus.type, c.effects.reverb.type, c.effects.delay], ['CHORUS', 'REVERB', undefined]);
  const away = o.fromCommon({ ...c, extra: {} }, o.init()); assert.deepEqual(page(away.data), page(d)); assert.equal(away.data.length, o.size); assert.ok(away.report.approximated.length);
  const other = o.fromCommon({ model: 1, kind: 'patch', effects: { modulation: { type: 'Leslie', level: 0.5 }, delay: { type: 'Echo', level: 0.5, time: 1, feedback: 0 }, reverb: { type: 'Hall', level: 1 } } }, o.init());
  assert.deepEqual([get(other.data, 'type1'), get(other.data, 'type2'), other.report.dropped.length], [21, 2, 1]); assert.equal(get(other.data, 'ctrl21'), 127);
  const none = o.fromCommon({ model: 1, kind: 'patch' }, o.init()); assert.deepEqual([get(none.data, 'on1'), get(none.data, 'on2')], [0, 0]);
  assert.equal(o.toCommon(T.init({ type1: 32, on2: 0 })).effects.reverb, undefined, 'a gate is not a reverb');
});

test('Play and Stop, and no System Exclusive', async () => {
  const sent = []; for (const a of o.actions) await a.run({ send: (m) => sent.push(m) }); assert.deepEqual(sent, [[0xfa], [0xfc]]);
  assert.ok(def.noSysex && def.link({ output: 'SP-606' }).key === 'usb' && def.link({ output: 'DIN 1' }).key === 'din'); assert.equal(def.simulate().handle([0xf0, 0x41, 0x10, 0xf7]), null);
});
