// Manikin Memotron: its messages, the display texts, following the panel, the demo unit. Its own program runs in manikin-memotron-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { PARAMS, init, simulate, panText, parsePan, applyPanel, sameAsA, _test } from '../js/devices/defs/manikin-memotron.js';

const { sound, P } = _test, ctx = { channel: 4 };

test('Memotron: every control has its own controller and is sent on the channel', () => {
  assert.equal(new Set(PARAMS.map((p) => p.cc)).size, PARAMS.length);
  const d = init(); d[P.panB.offset] = 10; assert.deepEqual(sound.sendParam(P.panB, 10, d, ctx), [0xb4, 30, 10]);
  assert.deepEqual(['volumeA', 'attackC', 'releaseB', 'fade', 'pitch', 'half'].map((k) => P[k].cc), [20, 25, 27, 1, 95, 12]);
});
test('Memotron: Send all and "A to all tracks" set the demo unit as the page', async () => {
  const u = simulate({ channel: 4 }), d = init(); for (const p of PARAMS) d[p.offset] = p.options ? 127 - p.rest : 5 + 3 * p.offset;
  for (const m of sound.sendAll.build(d, ctx)) u.handle(m); assert.deepEqual([...u.state.data], [...d]);
  let now = d; const api = { data: d, ctx, setData: (x) => { now = x; }, needsConnection: () => true, send: (l) => l.forEach((m) => u.handle(m)) };
  await sound.actions[0].run(api); assert.deepEqual([...u.state.data], [...now]); assert.deepEqual([...now], [...sameAsA(d)]); assert.deepEqual([...now.slice(8, 12)], [...d.slice(0, 4)]);
});
test('Memotron: Panorama reads as on its display and can be typed', () => {
  assert.deepEqual([0, 60, 64, 73, 127].map(panText), ['L64', 'L04', 'C00', 'R09', 'R63']);
  for (let v = 0; v < 128; v++) assert.equal(parsePan(panText(v)), v);
  assert.deepEqual([parsePan('l10'), parsePan('C'), parsePan('100'), parsePan('x'), parsePan('')], [54, 64, 100, null, null]);
  for (const v of [0, 64, 127, 30]) assert.equal(P.fade.parse(P.fade.format(v)), v);
});
test('Memotron: the page follows the panel, and only what the panel sends', () => {
  const d = init(); assert.ok(applyPanel(d, [0xb0, 74, 33]) && applyPanel(d, [0xe0, 0, 90]) && applyPanel(d, [0xb0, 12, 127]));
  assert.deepEqual([d[P.tone.offset], d[P.pitch.offset], d[P.half.offset]], [33, 90, 127]);
  assert.ok(!applyPanel(d, [0xb0, 20, 1]) && !applyPanel(d, [0xb0, 122, 0]) && !applyPanel(d, [0x90, 60, 1]));
});
test('Memotron: identity, channel modes, keys of the demo unit', () => {
  const u = simulate({ deviceId: 3 }); assert.deepEqual(u.handle([0xf0, 0x7e, 5, 6, 1, 0xf7]), []);
  const [r] = u.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(r), 'Memotron (OS v1.3)'); assert.equal(def.describeIdentity([0xf0, 0x7e, 0, 6, 2, 0x41, 1, 1, 0, 0, 0, 0, 0, 0, 0xf7]), null);
  u.handle([0xb0, 125, 0]); assert.equal(u.state.channel, 16); u.handle([0xb7, 124, 0]); assert.equal(u.state.channel, 0);
  for (const n of [42, 43, 77, 78]) u.handle([0x90, n, 100]); assert.deepEqual([...u.state.held], [43, 77]); u.handle([0xb0, 123, 0]); assert.equal(u.state.held.size, 0);
});
