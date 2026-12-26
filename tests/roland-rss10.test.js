// Roland RSS-10: the editor's messages, positions, map, translator and demo unit. The same against the unit's own program, run
// in an emulator: tests/roland-rss10-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, parseParam } from '../js/core/model/memmap.js';
import rss10, * as R from '../js/devices/defs/roland-rss10.js';
import { places, dropped, unscale, FAR } from '../js/devices/defs/roland-rss10-map.js';

const [space, system] = rss10.objects, { O, G } = R._test, ctx = { deviceId: 0 };
const P = (key) => space.params.find((p) => p.key === key), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const set = (d, key, v) => { writeParam(d, P(key), v); P(key).after?.(d); return d; }, label = (d, key) => formatParam(view(P(key), d), readParam(d, P(key)));
const seen = (d) => space.params.filter((p) => !view(p, d).hidden).map((p) => p.key).join(' ');

test('RSS-10: messages', () => {
  const d = set(set(R.initial(), 'azA', 90), 'distA', 200);
  assert.deepEqual(R.placeMsg(d, 'A', ctx), [0xf0, 0x41, 0, 0x6c, 0x12, 8, 0, 0, 0, 0x38, 0x7e, 0, 0, 0, 0x42, 0xf7], 'right: Y below 0, 14 bits, low half first');
  assert.deepEqual(P('func').send(0, ctx, d)[0], [0xf0, 0x41, 0, 0x6c, 0x12, 0, 0, 0x21, 0x5f, 0xf7]); assert.equal(P('func').send(0, ctx, d).length, 3, 'with source B, which the unit did not take while it flew');
  assert.equal(R.placeMsg(d, 'B', { deviceId: 63 })[2], 63); assert.equal(rss10.recognise(R.placeMsg(d, 'B', ctx)), true); assert.equal(R.parse([0xf0, 0x41, 0, 0x6d, 0x12, 8, 0, 1, 0, 0xf7]), null);
  assert.deepEqual(space.sendAll.build(d, ctx)[0].slice(5, 8), [3, 0x0b, 1]); assert.deepEqual(space.sendAll.build(d, ctx).at(-1).slice(5, 8), [3, 0x0b, 0], 'held values are used at the end');
  assert.match(rss10.describe(R.placeMsg(d, 'A', ctx)), /source A: 90° right, 0° up, 2 m/);
});

test('RSS-10: every place comes back from its message', () => {
  for (const dist of [0, 1, 30, 100, 8191, 8192, 30000, FAR]) for (const el of [-90, -45, 0, 20, 90]) for (const az of [-179, -90, 0, 24, 135, 180]) {
    const at = { az, el, dist }, { xyz, u } = R.toXyz(at), b = R.fromXyz(xyz, u); assert.ok(xyz.every((x) => Math.abs(x) <= 8191)); assert.ok(Math.abs(b.dist - dist) <= (1 << u), `${dist} -> ${b.dist}`);
    if (dist >= 100) { assert.ok(Math.abs(b.el - el) <= 1); if (Math.abs(el) < 90) assert.ok([0, 1, 359, 360].includes(Math.abs(b.az - az)), `${az} -> ${b.az}`); }
  }
});

test('RSS-10: the page', () => {
  const d = R.initial(), src = (k) => ['az', 'el', 'dist', 'level', 'direct', 'mute', 'clip', 'limit'].map((x) => x + k).join(' '), rest = 'level size time wall flavor floor reflection floorColor';
  assert.equal(seen(d), `func out ${src('A')} ${src('B')} ${rest}`); assert.equal(seen(set(d, 'func', R.FLYING)), `func delay move out ${src('A')} ${rest}`); assert.equal(seen(set(d, 'func', R.TRANSAURAL)), 'func out');
  set(d, 'func', R.STATIONARY);
  assert.deepEqual([label(d, 'azA'), label(d, 'azB'), label(d, 'clipA'), label(d, 'size'), label(d, 'time')], ['24° left', '24° right', '1 m', '40', '4.0']);
  assert.deepEqual([parseParam(P('azA'), '30 left'), parseParam(P('azA'), '30° right'), parseParam(P('clipA'), '2.5'), parseParam(P('clipA'), '40 cm'), parseParam(P('elA'), '10 down')], [-30, 30, 250, 40, -10]);
  set(d, 'size', 0); assert.equal(label(d, 'time'), '4.0'); set(d, 'time', 0); assert.equal(label(d, 'time'), '0.10'); set(d, 'size', 10); assert.equal(label(d, 'time'), '1.0', '100 m: above 1 s'); assert.equal(view(P('time'), d).options.at(-1)[1], '40');
  for (const s of R._test.STARTS) { const x = s.make(); assert.deepEqual(space.fromSyx(space.toSyx(x, ctx)), x, s.name); }
});

test('RSS-10: the map', () => {
  assert.deepEqual(places({ az: 0, el: 0, dist: 0 }), [[106, 106], [330, 106]]);
  const [[x], [, y]] = places({ az: 90, el: 45, dist: 500 }); assert.ok(x > 106 && y < 106, 'right in the first view, up in the second');
  for (const at of [{ az: 40, el: 0, dist: 300 }, { az: -120, el: 0, dist: 2000 }, { az: 180, el: 0, dist: 50 }]) { const [[a, b]] = places(at), to = dropped(0, a, b, at); assert.equal(to.az, at.az); assert.ok(Math.abs(to.dist / at.dist - 1) < 0.06); }
  const at = { az: 180, el: -30, dist: 1000 }, [, [a, b]] = places(at), to = dropped(1, a, b, at); assert.equal(to.el, -30); assert.equal(unscale(500), FAR);
});

test('RSS-10: settings, demo unit, library', () => {
  const s = system.init(); s[G.angle] = 7; s[G.lock] = 1; s[G.partB] = 63; s[G.demo] = 90; s[G.groups + 61] = 1; s[G.cc] = 1; s[G.output] = 0;
  assert.deepEqual(system.fromSyx(system.toSyx(s, ctx)), s);
  const send = (key, v) => system.params.find((p) => p.key === key).send(v, ctx).slice(5, -2);
  assert.deepEqual([send('angle', 2), send('receive', 1), send('g61', 1), send('partA', 5)], [[0, 2, 10], [3, 14, 127], [2, 61, 1], [1, 0, 5]]);
  const u = rss10.simulate(), d = R._test.STARTS[5].make();
  for (const m of [...space.sendAll.build(d, ctx), ...system.sendAll.build(s, ctx)]) assert.deepEqual(u.handle(Uint8Array.from(m)), []);
  assert.deepEqual(u.state.space, d); assert.deepEqual(u.state.system, s); assert.equal(u.state.hold, false);
  for (const m of R._test.demoMsgs(ctx, 3)) u.handle(m); assert.equal(u.state.demo, 'plays');
  u.handle(P('func').send(0, { deviceId: 5 }, R.initial())[0]); assert.equal(u.state.space[O.func], R.FLYING, 'another device ID');
  assert.deepEqual(rss10.libraryItems([...space.toSyx(d, ctx), ...system.toSyx(s, ctx)]).map((x) => x.object), ['space', 'system']);
});

test('RSS-10: the translator', () => {
  for (const s of R._test.STARTS) { const d = s.make(); assert.deepEqual(space.fromCommon(space.toCommon(d), null).data, d); }
  const from = (effects) => space.fromCommon({ model: 1, kind: 'effect', effects }, null), x = from({ reverb: { type: 'LARGE HALL', seconds: 2.5, level: 0.5, preDelayMs: 20 }, chorus: {} });
  assert.deepEqual(['size', 'time', 'level'].map((k) => label(x.data, k)), ['40', '2.5', '64']); assert.equal(x.report.dropped.length, 2);
  assert.equal(label(from({ reverb: { type: 'ROOM 100', seconds: 0.5 } }).data, 'time'), '0.50', 'the size follows the reverb time');
});
