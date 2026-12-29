// Hammond XK-3 and XB-2 (docs/devices/hammond-xk3.md) against the tables of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import XK from '../js/devices/defs/hammond-xk3.js';
import XB from '../js/devices/defs/hammond-xb2.js';

const obj = (def, k) => def.objects.find((o) => o.key === k), par = (def, o, key) => { const p = obj(def, o).params.find((x) => x.key === key); assert.ok(p, `${o} ${key}`); return p; };
const hex = (l) => l.map((m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ')).join(', '), bytes = (s) => s.split(', ').map((m) => Uint8Array.from(m.split(' ').map((x) => parseInt(x, 16))));
const sent = (def, o, key, v, channel = 0) => hex(par(def, o, key).send(v, { channel }));
const after = (def, o, key, msgs, channel = 0, d = obj(def, o).init()) => { for (const m of bytes(msgs)) d = obj(def, o).receive(m, d, { channel }) ?? d; const p = par(def, o, key); return formatParam({ ...p, ...p.dynamic?.(d) }, readParam(d, p)); };

test('XK-3: the messages of its manual, pages 103 to 108', () => {
  assert.equal(sent(XK, 'sound', 'l2', 7), 'b1 51 19'); assert.equal(sent(XK, 'sound', 'p1', 8, 4), 'b6 52 11'); assert.equal(sent(XK, 'sound', 'u8', 8), 'b0 50 50'); // the manual's own example: lower 8' to 7
  assert.equal(sent(XK, 'sound', 'z2pan', 64), 'b0 62 42, b0 63 05, b0 06 40'); assert.equal(sent(XK, 'sound', 'pedVelocity', 4), 'b0 62 22, b0 63 08, b0 06 04'); assert.equal(sent(XK, 'sound', 'leslie', 1), 'b0 62 09, b0 63 00, b0 06 01');
  assert.equal(sent(XK, 'settings', 'tune', 440), 'b0 62 01, b0 63 02, b0 06 03, b0 26 38'); assert.equal(sent(XK, 'settings', 'load11_6', 1), 'b0 62 6b, b0 63 06, b0 06 01'); assert.equal(sent(XK, 'settings', 'transpose', 0x3a), 'b0 62 01, b0 63 00, b0 06 3a');
  assert.equal(sent(XK, 'sound', 'preset', 5 * 12 + 7), 'b0 00 05, b0 20 00, c0 07'); assert.equal(sent(XK, 'sound', 'lowerPreset', 11), 'b1 00 00, b1 20 00, c1 0b');
});

test('XK-3: the values that its manual names', () => {
  const text = (o, key, v) => formatParam(par(XK, o, key), v);
  assert.deepEqual([['settings', 'expMin', 6], ['settings', 'expLow', 9], ['settings', 'expHigh', 7], ['settings', 'expMin', 1], ['settings', 'expMin', 13]].map((x) => text(...x)), ['-35 dB', '-20 dB', '-30 dB', '-60 dB', '0 dB']);
  assert.deepEqual([['slowHorn', 5], ['slowBass', 9], ['fastHorn', 7], ['fastBass', 21], ['riseHorn', 10], ['riseBass', 13], ['fallHorn', 4], ['fallBass', 15], ['brakeHorn', 5], ['brakeBass', 19], ['volumeHorn', 12], ['angle', 4], ['distance', 1]].map(([k, v]) => text('sound', k, v)),
    ['36 rpm', '48 rpm', '393 rpm', '435 rpm', '2.2 s', '7.0 s', '1.0 s', '8.0 s', '1.2 s', '10.0 s', '0 dB', '120°', '0.6 m']);
  assert.deepEqual([['delay', 0], ['delay', 63], ['feedback', 31], ['bass', 0], ['foldLow', 0], ['foldHigh', 0x2b], ['bendTime', 0x31]].map(([k, v]) => text('sound', k, v)), ['4.7 ms', '1000 ms', '96%', '-9 dB', '1C', '4G', '5.0 s']);
});

test('XB-2: the messages of its manual, pages 167 and 168', () => {
  assert.equal(sent(XB, 'sound', 'l1', 3, 2), 'b2 51 0c'); assert.equal(sent(XB, 'sound', 'fast', 1), 'b0 62 00, b0 63 16, b0 06 7f'); assert.equal(sent(XB, 'sound', 'splitKey', 60), 'b0 62 00, b0 63 6a, b0 06 3c'); assert.equal(sent(XB, 'sound', 'preset', 32), 'c0 20');
  assert.equal(formatParam(par(XB, 'sound', 'splitKey'), 60), '6C'); assert.equal(formatParam(par(XB, 'sound', 'rise'), 127), '12.8 s'); assert.equal(after(XB, 'sound', 'fast', 'b0 62 00, b0 63 16, b0 06 7f'), 'On');
});

test('the pages follow the panel, and a preset makes the values unknown', () => {
  assert.equal(after(XK, 'sound', 'u3', 'b0 50 00'), '?'); assert.equal(after(XK, 'sound', 'u3', 'b0 50 1f'), '4'); assert.equal(after(XK, 'sound', 'u3', 'b1 50 1f'), '?'); assert.equal(after(XK, 'sound', 'l3', 'b1 51 1f'), '4'); assert.equal(after(XK, 'sound', 'revType', 'b0 62 0a, b0 63 05, b0 06 09'), 'Reverb + Delay');
  assert.equal(after(XK, 'sound', 'u3', 'b0 50 1f, b0 00 05, c0 07'), '?'); assert.equal(after(XK, 'sound', 'preset', 'b0 50 1f, b0 00 05, c0 07'), 'F - G'); assert.equal(after(XK, 'sound', 'u3', 'b0 50 1f, c1 03'), '4'); assert.equal(after(XK, 'sound', 'l3', 'b1 51 1f, c1 03'), '?');
  assert.equal(after(XK, 'settings', 'tune', 'b0 62 01, b0 63 02, b0 06 03, b0 26 42'), 'A = 450 Hz'); assert.equal(after(XK, 'settings', 'tune', 'b0 62 01, b0 63 02, b0 06 03, b0 26 42, c0 01'), 'A = 450 Hz');
  assert.equal(after(XK, 'sound', 'slowHorn', 'b0 62 06, b0 63 00, b0 06 05'), '36 rpm'); assert.equal(after(XK, 'sound', 'slowHorn', 'b0 62 06, b0 63 00, b0 06 05, b0 62 09, b0 63 07, b0 06 02'), '?');
  { const o = obj(XB, 'sound'), d = o.receive(bytes('b0 50 05')[0], o.init(), {}), p = par(XB, 'sound', 'patch'); writeParam(d, p, 4); p.after(d); assert.equal(after(XB, 'sound', 'u0', 'fe', 0, d), '?'); assert.equal(after(XB, 'sound', 'patch', 'fe', 0, d), '5'); }
});

test('every setting goes out and comes back; a page sends only what it knows', () => {
  for (const def of [XK, XB]) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const at = o._rows.filter((r) => r.at).map((r) => r.at.join(':')); assert.equal(new Set(at).size, at.length, 'each number once'); assert.deepEqual(o.sendAll.build(o.init(), { channel: 3 }), []);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) {
      let d = o.init(); const out = p.send(v, { channel: 3 }); for (const m of out) { assert.ok(m.slice(1).every((x) => x >= 0 && x < 128), `${p.key} ${v}`); d = o.receive(Uint8Array.from(m), d, { channel: 3 }) ?? d; }
      assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.equal(hex(o.sendAll.build(d, { channel: 3 })), hex(out)); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, `${p.key} ${p.format(v)}`);
    }
  }
});

test('the dumps that the units start', () => {
  for (const [def, type, label] of [[XK, 7, 'Combination settings'], [XB, 2, 'User memory']]) {
    const { dumps } = def._test, m = Uint8Array.from(dumps.packet(0, type, 130, Array.from({ length: 128 }, (_, i) => i * 2))); assert.equal(m.length, 267); assert.ok(dumps.good(m)); assert.ok(def.recognise(m)); assert.match(def.describe(m), /packet 130$/); assert.deepEqual(def.libraryItems([m]).map((x) => x.label), [label]);
    const bad = m.slice(); bad[20] ^= 1; assert.ok(!dumps.good(bad)); assert.match(def.describe(bad), /check sum wrong/);
  }
  assert.deepEqual([...XK._test.dumps.packet(0, 7, 0, [0x7e]).slice(9, 11)], [0x37, 0x45]); assert.ok(!XK.recognise(XB._test.dumps.packet(0, 2, 0, new Uint8Array(128)))); // 7E goes as 37 45
});
