// Roland KR-375 and HP-555G (roland-kr375.js, roland-hp555g.js): send only, from their MIDI Implementations. The tests know the printed tables and the
// demo unit; no unit and no program was there (docs/devices/roland-kr375.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const load = async (f) => { const m = await import(`../js/devices/defs/${f}.js`); return [m.default, m._test]; };
const KR = await load('roland-kr375'), HP = await load('roland-hp555g'), KR17 = await load('roland-kr17');
const { HP_ALL, HP_TONES, KR_ALL, KR_TONES, KR375_EFFECTS } = await import('../js/devices/defs/roland-kr375-data.js');
const { EFX_TEXTS } = await import('../js/devices/defs/roland-kr17-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (def, key) => def.objects.find((o) => o.key === key);

test('tones and drum sets as printed', () => {
  const count = (rows, lsb) => rows.filter((r) => r[2] === lsb && !/^Drum set/.test(r[3])).length;
  assert.deepEqual([0, 64, 65, 66, 67, 72].map((l) => count(KR_ALL, l)), [239, 92, 30, 17, 4, 136]); assert.deepEqual([0, 64, 65, 66, 67, 72].map((l) => count(HP_ALL, l)), [239, 91, 25, 16, 4, 136]);
  const at = (rows, pc, msb, lsb) => rows.find((r) => r[0] === pc && r[1] === msb && r[2] === lsb)?.[3];
  assert.deepEqual([[0, 8, 64], [3, 0, 64], [0x0a, 0, 64], [0x19, 16, 64], [0x78, 1, 64], [0x50, 0, 65], [0x66, 2, 65], [0x1e, 8, 66], [0x10, 32, 67], [0x3e, 16, 72], [0x22, 0, 64], [0x28, 0, 0]].map((x) => at(KR_ALL, ...x)),
    ['Grand Piano1', undefined, 'Music Box', 'Mandolin', 'Wah Brush Gt', 'CC Solo 2', 'Water Piano', 'Rock Rhythm', 'Full Organ 8', 'A.Brass 1 *', 'Picked Bs.', 'Violin']);
  assert.deepEqual([[3, 0, 64], [0x0a, 0, 64], [0x19, 16, 64], [0x50, 0, 65], [0x22, 0, 64], [0x16, 0, 0], [0x6a, 0, 0]].map((x) => at(HP_ALL, ...x)), ['Honky-tonk', 'Orgel', undefined, 'CC Solo', 'Picked Bass', 'Harmonica', 'Shamisen']);
  assert.equal(KR_TONES[0x38][0][1], 'GS Trumpet'); assert.equal(HP_TONES[0x38][0][1], 'Trumpet');
  assert.deepEqual([KR_ALL, HP_ALL].map((r) => r.filter((x) => /^Drum set/.test(x[3])).length), [13, 12]);
  for (const rows of [KR_ALL, HP_ALL]) { const seen = new Set(rows.map((r) => `${/^Drum/.test(r[3])}/${r.slice(0, 3)}`)); assert.equal(seen.size, rows.length); }
});
test('KR-375 effects: 40 and Thru, each start inside its range, depths 127', () => {
  assert.equal(KR375_EFFECTS.length, 41);
  for (const e of KR375_EFFECTS) for (const [n, name, text] of e.params) { const t = EFX_TEXTS[text], [a, b] = typeof t === 'number' ? [0, t] : [t[1] === 'L63' ? 0 : t[0], t[0] + t.length - 2]; assert.ok(e.start[n - 1] >= a && e.start[n - 1] <= b, `${e.name} ${name} ${e.start[n - 1]}`); }
  const fx = obj(KR[0], 'gsEffect'), d = fx.init(), type = fx.params[0]; assert.equal(fx.name(d), 'Thru'); assert.deepEqual([...d.slice(0x1a, 0x1f)], [0x7f, 0, 0x7f, 0, 0x7f]);
  writeParam(d, type, 0x120); type.after(d, 0x120); assert.deepEqual([...d.slice(3, 8), d[0x13], d[0x15], d[0x16]], [0x28, 0x10, 0x48, 0x50, 0x60, 0x40, 0x40, 0x70]); // the phaser; its equalizer is not printed and stays flat
});
test('send only, whole sends arrive in the demo unit, files come back', () => {
  let s = 5; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const [def, t] of [KR, HP]) {
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.probe, def.identity instanceof Function], [[], [], undefined, true]);
    for (const m of t.everything({ objectData: {}, ctx }).filter((x) => x[0] === 0xf0)) assert.ok(m[4] === 0x12 && m[5] === 0x40 && m.length <= 138);
    for (const [key, now] of [['gsParts', (x) => x.gs.parts], ['gsDrums', (x) => x.gs.drums], ['gsSystem', (x) => x.gs.system], ['gsEffect', (x) => x.effect], ['krExtra', (x) => x.extra]]) {
      const sim = def.simulate(), o = obj(def, key); if (!o) { assert.ok(def === HP[0] && key === 'gsEffect'); continue; } const d = o.init();
      if (key === 'gsEffect') { const e = KR375_EFFECTS[7]; d.set(e.type); d.set(e.start, 3); d[0x1a] = 99; d[32 + 3] = 1; } else for (const p of o.params) if (!p.readOnly && !p.hidden && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
      const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) sim.handle(u8(m));
      assert.equal(hex(now(sim.state)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d), key);
    }
  }
});
test('pages, GS reset, identity', async () => {
  assert.deepEqual([KR, HP].map(([d]) => obj(d, 'krExtra').page), ['Part effects', 'Tone remain']); assert.deepEqual([KR, HP].map(([d]) => obj(d, 'krExtra').params.length), [48, 16]);
  assert.ok(obj(KR17[0], 'krExtra').groupInfo['Organ footage']); assert.ok(!obj(KR[0], 'krExtra').groupInfo['Organ footage']);
  const reset = async ([def]) => { let text = ''; const out = []; await obj(def, 'gsParts').actions[0].run({ g: { objectData: {}, setObjectData() {} }, ctx, confirm: async (_t, x) => { text = x; return true; }, send: (m) => out.push(...list(m)) }); return [text, out.map(hex)]; };
  const [a, x] = await reset(KR), [b, y] = await reset(HP), off = hex(KR[1].set([0x40, 3, 0], [0, 1]));
  assert.match(a, /insertion effect goes off/); assert.doesNotMatch(b, /insertion/); assert.ok(x.includes(off)); assert.ok(!y.some((m) => m.startsWith('f04110421240 03'.replace(' ', ''))));
  assert.ok(!HP[0].isOwn(u8(HP[1].set([0x40, 3, 0], [1, 0])))); assert.deepEqual(obj(HP[0], 'gsParts').actions.map((n) => n.label), ['GS reset', 'Send everything', 'All tones', 'Tone by number']);
  const reply = KR[0].simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; for (const [d] of [KR, HP]) assert.ok(identityTakes({ sysex: '41' }, d, reply));
});
