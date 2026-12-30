// The Hammond M-solo editor (js/devices/defs/hammond-msolo.js): controllers, unknown settings, the demo unit, patches and the translator.
// Against the unit's own program: hammond-msolo-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/hammond-msolo.js';

const { table, ROWS, toWire, fromWire, TYPES } = def._test, page = def.objects[0], ctx = { channel: 3 }, u8 = (x) => Uint8Array.from(x);
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: (p.max ?? 127) - (p.min ?? 0) + 1 }, (_, i) => (p.min ?? 0) + i));
const known = (d) => Object.fromEntries(ROWS.map((r) => [r.key, table.value(d, r.key)]).filter(([, v]) => v !== null && v !== undefined));
const param = (key) => table.params.find((p) => p.key === key), OSC = (wave, more) => ({ on: true, wave, coarse: 0, fine: 0, level: 1, ...more });

test('at first every setting is unknown and nothing is sent; one controller per setting, on the channel of the page', () => {
  const d = table.init(); assert.deepEqual(known(d), {}); assert.deepEqual([...(page.sendAll.build(d, ctx) ?? [])], []);
  assert.equal(new Set(ROWS.map((r) => r.cc)).size, ROWS.length); assert.ok(!ROWS.some((r) => [102, 120, 121, 123].includes(r.cc)), 'the undocumented controller 102 is not used');
  for (const p of table.params) for (const v of valuesOf(p)) {
    const x = table.init(); p.set(x, v); const m = p.send(v, ctx, x); assert.equal(m.length, 1); assert.equal(m[0][0], 0xb3); assert.ok(m[0].every((b, i) => !i || (b >= 0 && b < 128)));
    const back = page.receive(u8(m[0]), table.init(), ctx); assert.equal(table.value(back, p.key), v, `${p.key} ${v}`);
  }
});

test('drawbars: 0 to 8 are 0, 16 ... 112, 127 on the wire, and other values of the unit are read as it reads them', () => {
  assert.deepEqual(Array.from({ length: 9 }, (_, v) => toWire([0xb0, 12, v])[2]), [0, 16, 32, 48, 64, 80, 96, 112, 127]);
  for (let v = 0; v < 128; v++) assert.equal(fromWire([0xb0, 27, v])[2], v === 127 ? 8 : v >> 4);
  assert.equal(toWire([0xb0, 28, 5])[2], 5); assert.equal(toWire([0xc0, 12])[1], 12);
});

test('another instrument type changes what the unit changes with it', () => {
  const d = table.init(); for (const k of ['m.on', 'l.stop', 'l.fast', 'p.on', 'l.bypass']) table.set(d, k, 127); table.set(d, 'm.level', 90); table.set(d, 's.wave', 4);
  param('type').set(d, 0); assert.deepEqual(['m.on', 'l.stop', 'l.fast', 'p.on', 'l.bypass', 'v.mode', 'm.level'].map((k) => table.value(d, k)), [0, 0, 0, 0, 0, 5, 90]);
  param('type').set(d, 5); assert.equal(table.value(d, 'l.bypass'), 127); assert.equal(table.value(d, 'm.level'), 0); assert.ok(!('s.wave' in known(d)));
  param('type').set(d, 1); assert.ok(!('m.level' in known(d)), 'the overdrive has its own level');
  table.set(d, 'm.on', 127); param('type').set(d, 1); assert.equal(table.value(d, 'm.on'), 127, 'the same type changes nothing');
});

test('demo unit: Send brings it to what the page shows; other channels are left alone', () => {
  const d = table.init(); for (const p of table.params) if (p.key !== 'type') { const v = valuesOf(p); table.set(d, p.key, v[(v.length * 2) / 3 | 0]); } table.set(d, 'type', 5);
  const sim = def.simulate(), all = page.sendAll.build(d, { channel: 0 }); for (const m of all) sim.handle(u8(m));
  assert.equal(all.length, ROWS.length); assert.equal(all[0][1], 72, 'the type goes first, as it changes other settings');
  assert.deepEqual(known(sim.state.data), known(d));
  assert.ok(!page.receive(u8([0xb1, 12, 127]), table.init(), { channel: 0 }), 'channel 2');
});

test('Select a patch: Program Change 0 to 2 and 127, and every setting is unknown then', async () => {
  const action = page.actions.find((a) => /patch/i.test(a.label)); assert.ok(action);
  for (const n of ['0', '1', '2', '127']) {
    const sent = []; let data = null; await action.run({ ctx, form: async (_t, fields) => { assert.deepEqual(fields[0].options.map((o) => o.value), ['0', '1', '2', '127']); return { n }; }, send: (m) => sent.push(m), setData: (d) => { data = d; } });
    assert.deepEqual(sent, [[0xc3, Number(n)]]); assert.deepEqual(known(data), {});
  }
  const none = []; await action.run({ ctx, form: async () => null, send: (m) => none.push(m), setData: (d) => none.push(d) }); assert.deepEqual(none, []);
});

test('translator: a synthesizer sound, an organ and strings; own sounds come back whole', () => {
  const get = (c) => { const r = page.fromCommon({ name: 'x', effects: {}, ...c }, table.init()); return { v: known(r.data), r: r.report }; };
  const synth = get({ osc: [OSC('square')], filter: { type: 'lp', cutoff: 0.5, resonance: 0.25, env: { attack: 0.1, decay: 0.5, sustain: 0, release: 0.5 } }, amp: { level: 1, env: { attack: 0, decay: 1, sustain: 1, release: 0.25 } } });
  assert.equal(TYPES[synth.v.type], 'Syn'); assert.equal(synth.v['s.wave'], 4); assert.ok(Math.abs(synth.v['s.cutoff'] - 64) < 3);
  const organ = get({ osc: [OSC('sine', { coarse: -12 }), OSC('sine', { level: 0.5 })], effects: { rotary: { type: 'rotary', level: 1, rate: 1 }, reverb: { type: 'Hall', level: 0.5 } } });
  assert.equal(TYPES[organ.v.type], 'B-3'); assert.deepEqual(Array.from({ length: 9 }, (_, i) => organ.v[`d${i}`]), [8, 0, 4, 0, 0, 0, 0, 0, 0]); assert.equal(organ.v['l.fast'], 127); assert.equal(organ.v['l.bypass'], 0); assert.equal(organ.v['r.level'], 95);
  assert.equal(TYPES[get({ osc: [OSC('rom:Strings')] }).v.type], 'Ens');
  for (let type = 0; type < 6; type++) {
    const d = page.init(); for (const p of table.params) if (p.key !== 'type') table.set(d, p.key, valuesOf(p)[1]); table.set(d, 'type', type);
    const c = page.toCommon(d); assert.ok(c.osc?.length); const back = page.fromCommon(c, table.init()); assert.deepEqual(known(back.data), known(d), TYPES[type]);
  }
});
