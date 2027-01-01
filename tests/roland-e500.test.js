// Roland E-500, E-500 OR, E-300, KR-75 (roland-e500.js): send only, from their MIDI Implementation. The tests know its tables and the demo unit; no unit
// and no program was there (docs/devices/roland-e500.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const load = async (f) => { const m = await import(`../js/devices/defs/${f}.js`); return [m.default, m._test]; };
const E500 = await load('roland-e500'), OR = await load('roland-e500or'), E300 = await load('roland-e300'), KR75 = await load('roland-kr75'), ALL = [E500, OR, E300, KR75];
const { ALL_TONES, OR_TONES, E500_EFFECTS, TONES } = await import('../js/devices/defs/roland-e500-data.js');
const { EFX_TEXTS } = await import('../js/devices/defs/roland-kr17-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (def, key) => def.objects.find((o) => o.key === key);

test('tones and drum sets as printed', () => {
  assert.equal(TONES.length, 128); assert.equal(TONES.flat().length, 239);
  const at = (rows, pc, msb, lsb) => rows.find((r) => r[0] === pc - 1 && r[1] === msb && r[2] === lsb)?.[3];
  assert.deepEqual([[17, 18, 0], [32, 16, 0], [66, 8, 0], [5, 24, 64], [40, 16, 64], [127, 7, 64], [20, 8, 65], [6, 8, 66], [17, 32, 67], [103, 4, 2], [26, 0, 64]].map((x) => at(ALL_TONES, ...x)),
    ['Pop Organ', 'Gt.Harmonics', 'Blow Sax', 'Sine Rhodes', 'SH101 Bass', 'Finger Snap', 'Church Organ', 'Hard FM EP', 'Full Organ 8', 'Big Panner *', 'Steel Guitar']);
  assert.ok(ALL_TONES.some((r) => r[0] === 25 && r[2] === 64 && r[3] === 'Drum set DANCE')); assert.equal(OR_TONES.length - ALL_TONES.length, 41);
  assert.equal(at(OR_TONES, 106, 0, 0x74), 'Bozouki *'); assert.equal(OR_TONES.at(-1)[3], 'Drum set Oriental Set 2 *');
  for (const rows of [ALL_TONES, OR_TONES]) { const seen = new Set(rows.map((r) => `${/^Drum/.test(r[3])}/${r.slice(0, 3)}`)); assert.equal(seen.size, rows.length); }
});
test('effects: 40 and Thru, each start inside its range', () => {
  assert.equal(E500_EFFECTS.length, 41);
  for (const e of E500_EFFECTS) for (const [n, name, text] of e.params) { const t = EFX_TEXTS[text], [a, b] = typeof t === 'number' ? [0, t] : [t[1] === 'L63' ? 0 : t[0], t[0] + t.length - 2]; assert.ok(e.start[n - 1] >= a && e.start[n - 1] <= b, `${e.name} ${name} ${e.start[n - 1]}`); }
  const fx = obj(E500[0], 'gsEffect'), d = fx.init(), type = fx.params[0]; assert.deepEqual([...d.slice(0, 2)], [0, 1]); assert.deepEqual([...d.slice(0x1a, 0x1f)], [0x7f, 0, 0x40, 0, 0x40]); // depth 127, control depths 64 assert.equal(fx.name(d), 'Thru'); assert.equal(fx.name(new Uint8Array(48)), 'Thru');
  writeParam(d, type, 0x120); type.after(d, 0x120); assert.deepEqual([...d.slice(3, 8), d[0x16]], [0x24, 0x10, 0x40, 0x10, 0x7f, 0x54]);
  assert.deepEqual([d[0x13], d[0x14]], [0x40, 0x40]); // the phaser's equalizer is not printed: it goes out flat, not as 0
});
test('send only, whole sends arrive in the demo unit, files come back', () => {
  let s = 3; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [def, t] of ALL) {
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.probe, def.identity instanceof Function], [[], [], undefined, true]);
    for (const m of t.everything({ objectData: {}, ctx }).filter((x) => x[0] === 0xf0)) assert.ok(m[4] === 0x12 && m[5] === 0x40 && m.length <= 138);
    for (const [key, now] of [['gsParts', (x) => x.gs.parts], ['gsDrums', (x) => x.gs.drums], ['gsSystem', (x) => x.gs.system], ['gsEffect', (x) => x.effect], ['krExtra', (x) => x.extra]]) {
      const sim = def.simulate(), o = obj(def, key), d = o.init();
      if (key === 'gsEffect') { const e = E500_EFFECTS[7]; d.set(e.type); d.set(e.start, 3); d[0x1a] = 99; d[32 + 3] = 1; } else for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
      const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) sim.handle(u8(m));
      assert.equal(hex(now(sim.state)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
    }
  }
});
test('Tone remain, All tones, GS reset, identity', async () => {
  const [def, T] = E500, x = obj(def, 'krExtra'); assert.equal(x.page, 'Tone remain'); assert.equal(x.params.length, 16); assert.equal(hex(x.params[0].send(0)), hex(T.set([0x40, 0x11, 0x25], [0])));
  const sent = [], acts = obj(def, 'gsParts').actions, act = acts.find((a) => a.label === 'All tones'); assert.deepEqual(acts.map((a) => a.label), ['GS reset', 'Send everything', 'All tones', 'Tone by number']);
  await act.run({ form: async (_t, f) => ({ ch: '4', tone: f[1].options.find((o) => /VS Organ/.test(o.label)).value }), send: (m) => sent.push(...m) }); assert.deepEqual(sent, [[0xb4, 0, 32], [0xb4, 32, 64], [0xc4, 16]]);
  const out = []; await acts[0].run({ g: { objectData: {}, setObjectData() {} }, ctx, confirm: async () => true, send: (m) => out.push(...list(m)) }); assert.equal(hex(out[1]), hex(T.set([0x40, 3, 0], [0, 1])));
  const reply = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; assert.equal(hex(reply), 'f07e1006024142000103000100' + '00f7');
  for (const [d] of ALL) assert.ok(identityTakes({ sysex: '41' }, d, reply));
  assert.deepEqual(ALL.map(([d]) => d.unitSetup.map((u) => u.name).join()), ['Composer', 'Composer', 'COMPUTER switch,Composer', 'COMPUTER switch,Composer']);
});
