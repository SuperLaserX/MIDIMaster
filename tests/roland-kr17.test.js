// Roland KR-17 / KR-15, KR-1077 / 977 / 577, KR-377 / 277 / HP-557R (roland-kr17.js): send only, built from their documents. These tests know the tables of
// the documents and the demo unit; no unit and no program was there (docs/devices/roland-kr17.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: kr17, _test: T } = await import('../js/devices/defs/roland-kr17.js');
const { default: kr1077, _test: T2 } = await import('../js/devices/defs/roland-kr1077.js');
const { default: kr377, _test: T3 } = await import('../js/devices/defs/roland-kr377.js');
const { EFFECTS, EFX_TEXTS, GS_TONES, LARGE_ONLY } = await import('../js/devices/defs/roland-kr17-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const obj = (def, key) => def.objects.find((o) => o.key === key), ALL = [[kr17, T], [kr1077, T2], [kr377, T3]];

test('the pages only send: no request, and every message is a data set of the GS model', () => {
  for (const [def, t] of ALL) {
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.probe], [[], [], undefined]);
    const msgs = t.everything({ objectData: {}, ctx }).filter((m) => m[0] === 0xf0);
    for (const m of msgs) { assert.deepEqual([...m.slice(1, 5)], [0x41, 0x10, 0x42, 0x12]); assert.ok(m.length <= 10 + 128); }
    assert.ok(!msgs.some((m) => m[5] === 0x41), 'Send everything leaves the drum maps'); assert.ok(!msgs.some((m) => m[5] === 0x40 && !m[6] && m[7] === 0x7f));
  }
});

test('whole sends arrive in the demo unit, and files come back', () => {
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [def] of ALL) for (const [key, now] of [['gsParts', (x) => x.gs.parts], ['gsDrums', (x) => x.gs.drums], ['gsSystem', (x) => x.gs.system], ['gsEffect', (x) => x.effect], ['krExtra', (x) => x.extra]]) {
    const sim = def.simulate(), o = obj(def, key), d = o.init();
    if (key === 'gsEffect') { const e = EFFECTS[7]; d.set(e.type); d.set(e.start, 3); d[0x1a] = 99; d[0x17] = 11; d[0x1b] = 0x71; d[32 + 3] = 1; } else for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) sim.handle(u8(m));
    assert.equal(hex(now(sim.state)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
  }
});

test('the effects are those of the documents', () => {
  const at = (def) => obj(def, 'gsEffect').params[0].options.length;
  assert.deepEqual([EFFECTS.length - 1, at(kr17), at(kr1077), at(kr377), LARGE_ONLY.length], [54, 55, 55, 41, 14]);
  for (const e of EFFECTS) for (const [n, name, text] of e.params) { const t = EFX_TEXTS[text], [a, b] = typeof t === 'number' ? [0, t] : [t[1] === 'L63' ? 0 : t[0], t[0] + t.length - 2]; assert.ok(e.start[n - 1] >= a && e.start[n - 1] <= b, `${e.name} ${name}`); }
  // as printed: 01 40 Hexa Chorus, 02 0C Band Pass Delay, 05 00 Keyboard Multi (the lines 9, 10, 11 after line 4 are 5, 6, 7)
  const e = (m, l) => EFFECTS.find((x) => x.type[0] === m && x.type[1] === l);
  assert.deepEqual(e(1, 0x40).start.slice(0, 6), [0x0a, 0x08, 0x48, 0x02, 0x38, 0x18]); assert.deepEqual(e(2, 0x0c).start.slice(5, 10), [0, 0x2b, 0x7f, 0x50, 3]); assert.deepEqual(e(5, 0).start.slice(0, 8), [0x28, 0x10, 0x43, 0x43, 0, 0x43, 0x3e, 0x47]);
  const fx = obj(kr17, 'gsEffect'), d = fx.init(), type = fx.params[0]; d[0x17] = 50; writeParam(d, type, 0x140); type.after(d, 0x140);
  assert.equal(d[0x17], 0, 'the sends go to 0 with a new type'); assert.deepEqual([...d.slice(3, 9)], [0x0a, 0x08, 0x48, 0x02, 0x38, 0x18]);
  assert.deepEqual(fx.params.find((p) => p.label === 'Controller 1').options.slice(-2).map((x) => x[0]), [0x71, 0x72]);
  assert.equal(hex(fx.params.find((p) => p.key === 'fxDepth').send(5)), 'f0411042124003' + '1a051ef7');
});

test('tones, tone shape, footage and tone by number', async () => {
  assert.equal(GS_TONES.flat().length, 226); assert.equal(T.GS.toneName(0, 11), 'Viberaphone'); assert.equal(T2.GS.toneName(0, 11), 'Vibraphone'); assert.equal(T.GS.toneName(16, 16), 'Pop Organ');
  assert.deepEqual([T.GS.PARTS.find((p) => p.mid === 0x10 && p.a === 0x32)].map((p) => [p.min, p.max]), [[0x0e, 0x72]]);
  { const d = obj(kr17, 'gsParts').init(); for (const p of T.GS.PARTS.filter((q) => q.label === 'Receive bank LSB')) assert.equal(p.get(d), 0); }
  const x = obj(kr17, 'krExtra'), feet = x.params.filter((p) => p.section === 'b1');
  assert.equal(hex(feet.find((p) => p.label === "8'").send(0x0f)), hex(T.set([0x40, 0x41, 0x55], [0x0f]))); assert.equal(hex(feet.find((p) => p.label === 'Percussion').send(0x42)), hex(T.set([0x40, 0x41, 0x52], [0x42])));
  const sent = [], act = obj(kr17, 'gsParts').actions.find((a) => a.label === 'Tone by number');
  await act.run({ form: async () => ({ ch: '2', msb: 25, lsb: 64, pc: 5 }), send: (m) => sent.push(...m) }); assert.deepEqual(sent, [[0xb2, 0, 25], [0xb2, 32, 64], [0xc2, 4]]);
});

test('GS reset sets the unit and the pages back, effect and footage too', async () => {
  const sim = kr17.simulate(), fresh = kr17.simulate(), data = {}, send = (m) => { for (const x of list(m)) sim.handle(u8(x)); }, api = { g: { objectData: data, setObjectData: (k, d) => { data[k] = d; } }, ctx, confirm: async () => true, send };
  const x = obj(kr17, 'krExtra'), d = x.init(); d.fill(1); d[4] = 0x41; send(x.sendAll.build(d, ctx)); const fx = obj(kr17, 'gsEffect'), e = fx.init(); e.set([1, 0x20]); send(fx.sendAll.build(e, ctx));
  await obj(kr17, 'gsParts').actions.find((a) => a.label === 'GS reset').run(api);
  assert.equal(hex(sim.state.gs.parts), hex(fresh.state.gs.parts)); assert.equal(hex(sim.state.extra), hex(fresh.state.extra)); assert.equal(hex(data.krExtra), hex(x.init())); assert.deepEqual([...sim.state.effect.slice(0, 2)], [0, 0]);
});

test('each entry takes the identities of its models', () => {
  const reply = (a, b) => u8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x42, 0, a, b, 0, 1, 0, 0, 0xf7]), entry = { sysex: '41' }, takes = (a, b) => ALL.map(([def]) => identityTakes(entry, def, reply(a, b)));
  assert.deepEqual(takes(0, 0x0f), [true, false, false]); assert.deepEqual(takes(0, 8), [false, true, false]); for (const m of [[2, 9], [1, 9], [6, 3]]) assert.deepEqual(takes(...m), [false, false, true]);
  for (const [def] of ALL) assert.ok(identityTakes(entry, def, def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
});
