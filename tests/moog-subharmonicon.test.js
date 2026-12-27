// Moog Subharmonicon: controllers, the two settings messages, the demo unit. Its own firmware runs in tests/moog-subharmonicon-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import sub, { PANEL, initPanel, setMsg, settingOf } from '../js/devices/defs/moog-subharmonicon.js';
import { formatParam } from '../js/core/model/memmap.js';

const [panel, global] = sub.objects, ctx = { channel: 2 }, list = (m) => (typeof m[0] === 'number' ? [m] : m);
const by = (k) => PANEL.find((p) => p.key === k);

test('keys, places and controllers are single; every value goes into its place and back', () => {
  assert.equal(new Set(PANEL.map((p) => p.key)).size, 12); assert.equal(new Set(PANEL.flatMap((p) => [p.cc, p.lsb]).filter(Boolean)).size, 18);
  const d = initPanel(); PANEL.forEach((p, i) => p.set(d, i * 9 + 4)); PANEL.forEach((p, i) => assert.equal(p.get(d), i * 9 + 4));
  for (const o of sub.objects) for (const p of o.params) { assert.ok(p.help); if (p.options) assert.equal(p.control, 'list'); }
});

test('messages', () => {
  assert.deepEqual(setMsg(1, 16), [0xf0, 4, 0x1b, 0x23, 1, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7]);
  assert.deepEqual(panel.sendParam(by('v1freq'), 0x2001, null, ctx), [[0xb2, 4, 64], [0xb2, 36, 1]]);
  assert.deepEqual(panel.sendParam(by('v2sub1'), 124, null, ctx), [[0xb2, 105, 124]]);
  assert.deepEqual(global.sendParam(global.params[2], 64, null, ctx), [0xb2, 91, 64]);
  for (const m of [...panel.sendAll.build(initPanel(), ctx), ...global.sendAll.build(global.init(), ctx)]) { assert.ok(m[0] === 0xb2 || settingOf(m)); assert.ok(sub.describe(m), m.join(' ')); }
  assert.deepEqual(settingOf(setMsg(2, 1)), { id: 2, value: 1 });
  for (const bad of [setMsg(1, 17), setMsg(2, 2), setMsg(3, 0), setMsg(1, 1).slice(0, 16), [0xf0, 4, 0x1b, 0x11, 0, 0xf7], [0xf0, 4, 0x1b, 0x38, 0, 0xf7]]) assert.equal(settingOf(bad), null);
});

test('values as people read them', () => {
  assert.equal(formatParam(by('v1freq'), 0x2000), '+0.00 semitones'); assert.equal(by('v1freq').parse('-30'), 0); assert.equal(by('v1freq').parse('7.5'), 0x2000 + 2048);
  assert.equal(by('vcaD').parse('2.5 s'), 8192); assert.equal(by('vcaD').format(8192), '2.50 s'); assert.equal(by('vcaD').parse('400 ms'), Math.round(16384 * 0.2));
  for (const k of ['v1freq', 'vcfA']) for (const v of [0, 700, 5181, 9000, 16383]) assert.ok(Math.abs(by(k).parse(by(k).format(v)) - v) < 40, `${k} ${v} ${by(k).format(v)}`);
  assert.equal(by('v1sub1').options[0][1], '16'); assert.equal(by('transpose').options[60][1], '60 C4');
});

test('the demo unit takes them; settings files go in and out', () => {
  const s = sub.simulate(); s.handle(setMsg(1, 2));
  const d = initPanel(); PANEL.forEach((p, i) => p.set(d, p.options ? p.options.at(-1 - (i % 2))[0] : 900 * i)); for (const m of panel.sendAll.build(d, ctx)) assert.deepEqual(s.handle(m), []);
  assert.deepEqual(s.state.panel, d); s.handle([0xb1, 4, 9]); assert.deepEqual(s.state.panel, d, 'another channel');
  s.handle([0xb2, 103, 7]); assert.deepEqual(s.state.panel, d, 'between two choices');
  s.handle([0xfa]); assert.ok(s.state.playing); s.handle([0xfc]); s.handle(setMsg(2, 0)); s.handle([0xfa]); assert.ok(!s.state.playing);
  s.handle([0xb2, 91, 50]); assert.deepEqual([...s.state.settings], [2, 0, 64]);
  assert.deepEqual([...global.fromSyx(global.toSyx(Uint8Array.from([16, 0, 127])))], [16, 0, 127]); assert.equal(global.fromSyx([[0xb0, 1, 2]]), null);
  assert.equal(sub.libraryItems([setMsg(1, 5)])[0].data[0], 5);
});
