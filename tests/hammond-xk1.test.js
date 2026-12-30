// Hammond XK-1 (docs/devices/hammond-xk1.md) against the tables of its manual, pages 94 to 101.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import XK from '../js/devices/defs/hammond-xk1.js';
import XK3 from '../js/devices/defs/hammond-xk3.js';

const obj = (k, def = XK) => def.objects.find((o) => o.key === k), par = (o, key) => { const p = obj(o).params.find((x) => x.key === key); assert.ok(p, `${o} ${key}`); return p; };
const hex = (l) => l.map((m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ')).join(', ');
const sent = (o, key, v, channel = 0) => hex(par(o, key).send(v, { channel })), text = (o, key, v) => formatParam(par(o, key), v);

test('the messages of the manual', () => {
  assert.equal(sent('sound', 'l2', 7), 'b1 51 19'); // its own example: lower 8' to 7
  assert.match(sent('sound', 'preset', 4 * 12 + 1), /^b0 00 04, .*c0 01$/); // its own example: bank 5, number 2
  assert.equal(text('sound', 'preset', 4 * 12 + 1), '5 - 2'); assert.equal(text('sound', 'preset', 143), '12 - Adjust'); assert.equal(sent('sound', 'lowerPreset', 11), 'c1 0b');
  assert.equal(sent('sound', 'vibMode', 3), 'b0 62 09, b0 63 02, b0 06 03'); assert.equal(sent('sound', 'depthC3', 15), 'b0 62 09, b0 63 14, b0 06 0f'); assert.equal(sent('sound', 'vibEmphasis', 9), 'b0 62 09, b0 63 16, b0 06 09');
  assert.equal(sent('sound', 'extraType', 7), 'b0 62 30, b0 63 01, b0 06 07'); assert.equal(sent('sound', 'leslieReverb', 1), 'b0 62 0a, b0 63 0a, b0 06 01'); assert.equal(sent('sound', 'pedVoice', 3), 'b0 62 22, b0 63 00, b0 06 03');
  assert.equal(sent('settings', 'button', 8), 'b0 62 02, b0 63 07, b0 06 08'); assert.equal(sent('settings', 'load11_7', 1), 'b0 62 6b, b0 63 07, b0 06 01'); assert.equal(sent('settings', 'tune', 440), 'b0 62 01, b0 63 02, b0 06 03, b0 26 38');
});

test('the values that the manual names, and what the XK-1 does not have', () => {
  assert.deepEqual([['slowHorn', 5], ['slowBass', 99], ['fastBass', 7], ['fastHorn', 27], ['odExp', 2], ['z2damper', 2], ['extraOctave', 0x42]].map(([k, v]) => text('sound', k, v)), ['36 rpm', '318 rpm', '393 rpm', '453 rpm', 'Overdrive only', 'Foot switch ring', '+2']);
  assert.deepEqual([['wheelsB', 0], ['wheelsM', 0], ['wheelsX', 0], ['expSource', 2], ['fsTip', 9], ['button', 0]].map(([k, v]) => text('settings', k, v)), ['Real B-3', 'Full Flats', 'Classic X-5', 'MIDI IN', 'Delay Time', 'Extra Voice']);
  for (const k of ['vibrato', 'odType', 'blend', 'crossover', 'odPhase']) assert.ok(!obj('sound').params.some((p) => p.key === k), k);
  assert.deepEqual([par('settings', 'expSource').options.length, par('settings', 'wheelsB').options.length, obj('settings')._rows.filter((r) => /^load/.test(r.key)).length], [3, 4, 96]);
  assert.equal(obj('sound', XK3)._rows.find((r) => r.key === 'odExp').options.length, 2, 'the rows of the XK-3 stay as they are');
});

test('every setting goes out and comes back; a page sends only what it knows', () => {
  for (const o of XK.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const at = o._rows.filter((r) => r.at).map((r) => r.at.join(':')); assert.equal(new Set(at).size, at.length, 'each number once'); assert.deepEqual(o.sendAll.build(o.init(), { channel: 3 }), []);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x).filter((x) => x !== 0xffffff) : [paramRange(p).min, paramRange(p).max]) {
      let d = o.init(); const out = p.send(v, { channel: 3 }); for (const m of out) { assert.ok(m.slice(1).every((x) => x >= 0 && x < 128), `${p.key} ${v}`); assert.equal(XK.neverSend(Uint8Array.from(m)), null); d = o.receive(Uint8Array.from(m), d, { channel: 3 }) ?? d; }
      assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, `${p.key} ${p.format(v)}`);
    }
  }
  const o = obj('sound'), d = o.init(); writeParam(d, par('sound', 'depthV1'), 4); assert.equal(hex(o.sendAll.build(d, { channel: 0 })), 'b0 62 09, b0 63 0f, b0 06 04');
});

test('a dump of the organ is kept, never sent back; no reset, no request', () => {
  const { dumps } = XK._test, m = Uint8Array.from(dumps.packet(0, 2, 311, Array.from({ length: 64 }, (_, i) => i * 4)));
  assert.equal(m.length, 139); assert.ok(dumps.good(m)); assert.ok(XK.recognise(m)); assert.match(XK.describe(m), /Whole memory, packet 311$/); assert.equal(XK.libraryItems([m]).length, 1);
  assert.deepEqual([...dumps.packet(0, 2, 0, [0x7e, ...new Array(63).fill(0)]).slice(9, 11)], [0x37, 0x45], 'the example of the manual');
  const bad = m.slice(); bad[20] ^= 1; assert.ok(!dumps.good(bad));
  assert.ok(!XK3.recognise(m)); assert.ok(!XK.recognise(Uint8Array.from(XK3._test.dumps.packet(0, 7, 0, new Uint8Array(128)))));
  for (const x of [m, [0xf0, 0x55, 0, 0x10, 0x15, 0x12, 2, 0xf7], [0xf0, 0x55, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0x7f, 0x42, 0xf7]]) { assert.ok(XK.neverSend(Uint8Array.from(x))); assert.ok(XK.skipOnSend(Uint8Array.from(x))); }
});
