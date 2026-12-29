// Roland D2 editor against its owner's manual (docs/devices/roland-d2.md): the example of p. 107, sizes, reserved bytes, banks, names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T } = await import('../js/devices/defs/roland-d2.js'), mc = (await import('../js/devices/defs/roland-mc307.js')).default;
const { writeParam } = await import('../js/core/model/memmap.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k), ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const hx = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();

test('the manual: REVERB TYPE HALL2, total sizes, reserved bytes', () => {
  const o = obj('setup'), d = o.init(), p = o.params.find((x) => x.label === 'Reverb type'); writeParam(d, p, 5);
  assert.equal(hx([p.send(5, ctx, d)].flat(2)), 'F0 41 10 00 0B 12 01 00 00 28 05 52 F7');
  const size = (b, i) => b.parts[i].size, shown = (b, i) => { const { offset, size: n } = b.parts[i]; return b.params.filter((x) => x.offset >= offset && x.offset < offset + n && !x.hidden).length; }, B = [[T.systemBuilt, 0], [T.setupBuilt, 0], [T.setupBuilt, 1], [T.patchBuilt, 0], [T.patchBuilt, 1], [T.rhythmBuilt, 1]];
  assert.deepEqual(B.map((x) => size(...x)), [0x62, 0x44, 0x1a, 0x4a, 129, 0x3a]); assert.deepEqual(B.map((x) => shown(...x)), [10, 33, 11, 16, 116, 52]);
  assert.equal(T.rhythmBuilt.parts.length, 65); assert.equal(def.fromDocs, true); assert.equal(def.groove, undefined);
});

test('banks, names and waves of the manual', () => {
  assert.deepEqual(T.BANKS.map((b) => [b.type, b.id, b.msb, b.lsb, b.count ?? 128]), [[0, 3, 81, 0, 128], [0, 4, 81, 1, 128], [0, 5, 81, 2, 128], [0, 6, 81, 3, 128], [0, 7, 84, 0, 88], [3, 1, 85, 0, 128], [3, 2, 85, 1, 128]]);
  assert.deepEqual(T.RHYTHM_BANKS.map((b) => [b.type, b.id, b.msb, b.lsb, b.count]), [[0, 3, 81, 0, 26], [0, 4, 84, 0, 4], [3, 1, 85, 0, 20]]);
  const s = obj('patch').slots; assert.deepEqual([s.names(0)[0], s.names(3)[127], s.names(4)[0], s.names(4)[87], s.names(5)], ['Lead TB 1', 'Kick 3 Menu', 'SOLO Saw', 'Beats Kick', null]); assert.equal(s.names(4).length, 88);
  assert.deepEqual([s.slotLabel(4, 87), s.slotLabel(5, 0), s.slotLabel(6, 127)], ['P:E088', 'U:001', 'U:256']);
  assert.deepEqual(obj('rhythm').slots.names(1), ['Trance', 'House 3', '2step', 'R&B']);
  const type = obj('setup').params.find((p) => p.label === 'EFX type'); assert.equal(type.options.length, 25);
});

test('the effect switch of a key is 2 or 3, also in a rhythm set of the MC-307', () => {
  const o = obj('rhythm'), at = (d) => T.rhythmBuilt.parts.slice(1).map((x) => d[x.offset + 0x36]), other = obj('rhythm', mc), d = other.init(); d[T.rhythmBuilt.parts[3].offset + 0x36] = 1;
  assert.ok(at(o.init()).every((v) => v === 2)); const got = o.fromCommon(other.toCommon(d), o.init()).data; assert.equal(got.length, d.length); assert.ok(at(got).every((v) => v > 1));
  const own = o.init(); own[T.rhythmBuilt.parts[3].offset + 0x36] = 3; assert.deepEqual(o.fromCommon(o.toCommon(own), o.init()).data, own);
});

test('a patch comes back from its file', () => {
  const o = obj('patch'), d = o.init(), out = []; d[T.patchBuilt.parts[1].offset + 3] = 6; for (const v of o.toSyx(d, ctx)) { if (v === 0xf0) out.push([]); out.at(-1).push(v); }
  assert.deepEqual(Array.from(o.fromSyx(out.map((m) => Uint8Array.from(m)))), Array.from(d));
});
