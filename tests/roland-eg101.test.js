// Roland EG-101 (roland-eg101.js): send only, built from its documents. These tests know the tables of the documents and the demo unit; no unit and no
// program was there (docs/devices/roland-eg101.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T, unitForm, gsForm } = await import('../js/devices/defs/roland-eg101.js');
const { TONES, DRUM_SETS, STYLES } = await import('../js/devices/defs/roland-eg101-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), obj = (key) => def.objects.find((o) => o.key === key);
let s = 5; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };

test('charts: 448 tones, 12 drum sets, 64 styles', () => {
  assert.deepEqual([TONES.flat().length, DRUM_SETS.length, STYLES.length], [448, 12, 64]);
  const tone = (pc, bank) => TONES[pc - 1].find(([b]) => b === bank)?.[1];
  assert.deepEqual([tone(1, 64), tone(23, 67), tone(35, 74), tone(37, 72), tone(44, 66), tone(86, 68), tone(108, 67), tone(111, 74), tone(127, 70)], ['Lead TB 1', 'Dirty SB', 'Noisevox', 'Winky FX', 'Digi.Clav.', 'Applause', 'Wood Block', '909 Dist.OH', '606 BD Kit']);
  const style = (n) => STYLES.find(([x]) => x.startsWith(`${n} `)); assert.deepEqual([style(11), style(48), style(58), style(68), style(71), style(88)].map((x) => x.slice(1)), [[2, 40], [1, 30], [2, 71], [3, 22], [7, 41], [2, 79]]);
});

test('the messages: one setting each, model 00 18, no address outside the map', () => {
  const all = [...T.partsMessages(obj('gsParts').init()), ...T.systemMessages(obj('gsSystem').init(), ctx)], STARTS = new Set([...Array(0x14).keys()].filter((a) => a !== 1).concat([0x14, 0x15, 0x16, 0x17, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x40]));
  for (const m of all) {
    assert.equal(hex(m.slice(0, 6)), 'f04110001812'); const [a, b, c] = m.slice(6, 9), size = m.length - 11; assert.equal(a, 0x40);
    if (b < 2) { assert.ok(b ? (c >= 0x30 && c <= 0x3f && c !== 0x37) : [0, 4, 5, 6].includes(c)); assert.equal(size, !b && !c ? 4 : 1); continue; }
    if (b < 0x20) { assert.ok(STARTS.has(c), c.toString(16)); assert.equal(size, c === 0 || c === 0x17 ? 2 : c === 0x40 ? 12 : 1); } else { assert.ok(b < 0x30 && (c & 15) <= 10 && c < 0x5b); assert.equal(size, 1); }
  }
  assert.equal(hex(unitForm([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 1, 0x30, 2, 0x0d, 0xf7])), 'f04110001812400130020df7'); // the example of p. 12 with the model of p. 8
  const o = obj('gsParts'), tune = o.params.find((p) => p.key === 'b1_43'), d = o.init(); writeParam(d, tune, 50); const [m] = o.sendParam(tune, 50, d, ctx); assert.deepEqual([m[7], m[8], m.length], [0x11, 0x40, 23]);
});

test('whole sends arrive in the demo unit, and files come back', () => {
  for (const [key, area] of [['gsParts', 'parts'], ['gsSystem', 'system']]) {
    const sim = def.simulate(), o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && !p.hidden && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = o.sendAll.build(d, ctx).map(u8); for (const m of msgs) sim.handle(m);
    assert.equal(hex(sim.state.gs[area]), hex(d), key); assert.equal(hex(o.fromSyx(msgs)), hex(d), key); assert.ok(msgs.every((m) => def.recognise(m)));
    const items = def.libraryItems(msgs); assert.ok(items.length); for (const i of items) assert.ok((i.msgs ?? []).every((m) => m[3] === 0 && m[4] === 0x18));
  }
  assert.ok(!def.recognise(u8([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 1, 0x30, 2, 0x0d, 0xf7])), 'a GS unit is not this one'); assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad));
  assert.equal(hex(gsForm(u8(unitForm([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 1, 0x30, 2, 0x0d, 0xf7])))), 'f0411042124001300' + '20df7');
});

test('Starting values and Send changes', async () => {
  const sim = def.simulate(), data = {}, sent = [], api = { ctx, confirm: async () => true, send: (m) => sent.push(...m), g: { ctx, objectData: data, setObjectData: (k, d) => { data[k] = d; } } }, act = (n) => obj('gsParts').actions.find((a) => a.label === n);
  await act('Starting values').run(api); assert.equal(hex(data.gsParts), hex(obj('gsParts').init())); for (const m of sent) sim.handle(u8(m)); assert.equal(hex(sim.state.gs.parts), hex(data.gsParts));
  const level = obj('gsParts').params.find((p) => p.key === 'b2_19'); writeParam(data.gsParts, level, 77); sent.length = 0; await act('Send changes').run(api);
  assert.equal(sent.length, 33); assert.equal(sent.filter((m) => m[8] === 0x19).length, 1);
});

test('drum instruments by NRPN, styles, samples', async () => {
  const o = obj('drumSounds'), d = o.init(), p = o.params.find((x) => x.key === 'd36_1'); assert.match(p.group, /^C2 \(36\) BD$/); assert.deepEqual(p.send(0, ctx, d), []);
  const m = p.send(101, ctx, d); assert.equal(hex(m[0].slice(6, 10)), '40100a01'); assert.deepEqual(m.slice(1, 4), [[0xb9, 99, 0x1a], [0xb9, 98, 36], [0xb9, 6, 100]]);
  d[0] = 1; const k = p.send(101, ctx, d); assert.equal(hex(k[0].slice(6, 10)), '401f0a01'); assert.equal(k[1][0], 0xbf); writeParam(d, p, 101); assert.equal(o.sendAll.build(d).length, 6);
  const a = obj('arranger'), style = a.params.find((x) => x.key === 'style'), t = a.init(); writeParam(t, style, 24); assert.deepEqual(style.send(24, ctx, t), [[0xb9, 0, 1], [0xb9, 0x20, 23], [0xc9, 0]]);
  const sent = []; await a.actions.find((x) => x.label === 'Play a sample').run({ form: async () => ({ pad: '75', on: 'on' }), send: (x) => sent.push(...x) }); assert.deepEqual(sent, [[0x9a, 75, 100]]);
});
