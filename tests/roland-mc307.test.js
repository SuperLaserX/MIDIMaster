// Roland MC-307 editor against its owner's manual (docs/devices/roland-mc307.md): sizes, reserved bytes, banks, the examples of p. 206-207.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T, RESERVED } = await import('../js/devices/defs/roland-mc307.js');
const jx = (await import('../js/devices/defs/roland-jx305.js')).default;
const N = await import('../js/devices/defs/roland-mc307-names.js');
const { writeParam } = await import('../js/core/model/memmap.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const hx = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();

test('the manual: REVERB TYPE HALL2, and the total sizes', () => {
  const o = obj('setup'), d = o.init(), p = o.params.find((x) => x.label === 'Reverb type');
  writeParam(d, p, 5);
  assert.equal(hx([p.send(5, ctx, d)].flat(2)), 'F0 41 10 00 0B 12 01 00 00 28 05 52 F7');
  const size = (b, i) => b.parts[i].size;
  assert.deepEqual([size(T.systemBuilt, 0), size(T.systemBuilt, 1), size(T.setupBuilt, 0), size(T.setupBuilt, 1), size(T.patchBuilt, 0), size(T.patchBuilt, 1), size(T.rhythmBuilt, 0), size(T.rhythmBuilt, 1)],
    [0x62, 0x0c, 0x44, 0x1a, 0x4a, 129, 0x0c, 0x3a]);
  assert.equal(T.systemBuilt.parts.length, 8); // seven scale tunes: none for part R
});

test('reserved bytes are not shown, all the others are', () => {
  const shown = (b, i) => { const { offset, size } = b.parts[i]; return b.params.filter((p) => p.offset >= offset && p.offset < offset + size && !p.hidden).length; };
  assert.deepEqual([shown(T.systemBuilt, 0), shown(T.setupBuilt, 0), shown(T.setupBuilt, 1), shown(T.patchBuilt, 0), shown(T.patchBuilt, 1), shown(T.rhythmBuilt, 1)], [10, 33, 11, 16, 116, 52]);
  assert.ok(RESERVED.part.some(([a]) => a === 1)); // the channel of a part
  assert.equal(def.groove, undefined);
  assert.deepEqual(def.objects.map((o) => o.key), ['patch', 'rhythm', 'setup', 'system']);
});

test('banks, names and waves of the manual', () => {
  assert.deepEqual(T.BANKS.map((b) => [b.type, b.id, b.msb, b.lsb, b.count ?? 128]), [[0, 3, 81, 0, 128], [0, 4, 81, 1, 128], [0, 5, 81, 2, 128], [0, 6, 81, 3, 128], [0, 7, 83, 0, 128], [0, 8, 83, 1, 128], [0, 9, 83, 2, 32], [3, 1, 85, 0, 128], [3, 2, 85, 1, 128]]);
  assert.deepEqual(T.RHYTHM_BANKS.map((b) => [b.type, b.id, b.msb, b.lsb, b.count]), [[0, 3, 81, 0, 26], [0, 4, 83, 0, 14], [3, 1, 85, 0, 20]]);
  assert.deepEqual([N.WAVES_C307.length, N.PATCHES.map((x) => x.length), N.RHYTHMS.map((x) => x.length)], [236, [128, 128, 128, 128, 128, 128, 32], [26, 14]]);
  const s = obj('patch').slots;
  assert.equal(s.names(4)[0], 'Dist TB 6'); assert.equal(s.names(7), null); assert.equal(s.slotLabel(6, 31), 'P:G032');
  const type = obj('setup').params.find((p) => p.label === 'EFX type');
  assert.equal(type.options.length, 25); assert.equal(type.options.at(-1)[1], 'ISOLATOR');
});

test('patches pass to the JX-305; waves it has not are named', () => {
  const o = obj('patch'), d = o.init(), at = T.patchBuilt.parts[1].offset;
  d.set([3, 6, 4], at + 2); // C101
  const there = obj('patch', jx).fromCommon(o.toCommon(d), obj('patch', jx).init());
  assert.equal(there.data.length, d.length);
  const own = o.fromSyx(split(o.toSyx(d, ctx)));
  assert.deepEqual(Array.from(own), Array.from(d));
  function split(s) { const out = []; for (const v of s) { if (v === 0xf0) out.push([]); out.at(-1).push(v); } return out.map((m) => Uint8Array.from(m)); }
});
