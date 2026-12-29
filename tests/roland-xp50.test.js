// The XP-50 editor (made from Roland's manual) with its simulator: banks, boards, the address map, the manual's own examples, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, XP50_BLOCKS } from '../js/devices/defs/roland-xp50.js';
import xp60 from '../js/devices/defs/roland-xp60.js';
import jv1080 from '../js/devices/defs/roland-jv1080.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const built = { system: T.sysBuilt, patch: T.patchBuilt, performance: T.perfBuilt, rhythm: T.rhythmBuilt };
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');

test('sizes of the address map; every byte has a parameter in range, no text of another unit', () => {
  assert.deepEqual(Object.values(XP50_BLOCKS).map((b) => b.size), [0x52, 12, 12, 0x42, 0x19, 0x49, 0x81, 12, 0x3a]);
  assert.deepEqual(Object.values(built).map((b) => b.size), [0x52 + 17 * 12, 0x49 + 4 * 0x81, 0x42 + 16 * 0x19, 12 + 64 * 0x3a]);
  for (const [key, b] of Object.entries(built)) {
    const seen = new Uint8Array(b.size), d = obj(key).init();
    for (const p of b.params) {
      for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) }; if (q.hidden) continue;
      const v = readParam(d, p); assert.ok(v >= q.min && v <= q.max, `${q.label} ${v}`);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${q.label} ${v} in its list`);
      assert.ok(!/JV-|XP-[368]|CARD|rpeggio|undefined/.test(JSON.stringify([q.label, q.help, q.options, p.group])), `${q.label}: a text of another unit`);
    }
    assert.ok(seen.every((n) => n === 1), key);
  }
  const range = (l) => paramRange(T.sysBuilt.params.find((p) => p.label === l));
  assert.equal(range('Pedal 1 assign').max, 102); assert.equal(range('Bank select group 7 LSB').max, 127);
});

test('the examples of the manual (p. 148)', () => {
  const p = T.perfBuilt.params.find((x) => x.label === 'Reverb type'), d = obj('performance').init();
  writeParam(d, p, 6); assert.equal(d[0x28], 6);
  const m = obj('performance').sendAll.build(d, ctx); const part = m.find((x) => hex(x.slice(0, 9)) === 'f0 41 10 6a 12 01 00 00 00'); assert.ok(part); assert.equal(part.length, 9 + 0x42 + 2); assert.equal(part[9 + 0x28], 6);
  // "Retrieving data for USER:03 Performance Part 3": the unit answers 19h bytes
  const sim = def.simulate(), a = sim.handle([0xf0, 0x41, 0x10, 0x6a, 0x11, 0x10, 0x02, 0x12, 0, 0, 0, 0, 0x19, 0x43, 0xf7]).flat();
  assert.equal(hex(a.slice(0, 9)), 'f0 41 10 6a 12 10 02 12 00'); assert.equal(a.length, 9 + 0x19 + 2);
});

test('banks', () => {
  assert.deepEqual(T.PATCH_BANKS.slice(0, 5).map((b) => `${b.label} ${b.msb}/${b.lsb}`), ['USER 80/0', 'PR-A 81/0', 'PR-B 81/1', 'PR-C 81/2', 'PR-D (GM) 81/3']);
  assert.deepEqual(T.PATCH_BANKS.slice(5).map((b) => `${b.msb}/${b.lsb}`), Array.from({ length: 8 }, (_, i) => `84/${i}`));
  assert.equal(obj('performance').slots.names(1, ctx)[1], 'Analectro'); assert.equal(obj('performance').slots.names(2, ctx)[31], 'All FX');
});

test('files and translators', () => {
  for (const [key, b] of Object.entries(built)) {
    const o = obj(key), d = o.init(); for (const p of b.params) if (p.group !== 'Name' && !/^EFX param/.test(p.label)) writeParam(d, p, p.max);
    const msgs = o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key); assert.deepEqual(def.libraryItems(msgs).map((x) => x.object), [key]);
    if (!o.toCommon) continue;
    const i = o.init(); assert.deepEqual(Array.from(o.fromCommon(o.toCommon(i), o.init()).data), Array.from(i), key);
  }
  // the same patch from an XP-60 and from a JV-1080
  const his = obj('patch', xp60).init(), mine = obj('patch').fromCommon(obj('patch', xp60).toCommon(his), obj('patch').init()); assert.deepEqual(Array.from(mine.data), Array.from(his));
  const old = obj('patch', jv1080).init(), got = obj('patch').fromCommon(obj('patch', jv1080).toCommon(old), obj('patch').init()); assert.deepEqual(Array.from(got.data.slice(0, 72)), Array.from(old.slice(0, 72)));
  assert.ok(def.prefer(obj('system').sendAll.build(obj('system').init(), ctx).map((m) => Uint8Array.from(m))) === 2);
});
