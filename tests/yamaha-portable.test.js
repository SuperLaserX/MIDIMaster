import test from 'node:test';
import assert from 'node:assert/strict';
import psr280, { _test as U280 } from '../js/devices/defs/yamaha-psr280.js';
import psr350, { _test as U350 } from '../js/devices/defs/yamaha-psr350.js';
import psr230, { _test as U230 } from '../js/devices/defs/yamaha-psr230.js';
import { _test as T } from '../js/devices/defs/yamaha-portable.js';

const ctx = { channel: 0 }, hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' '), param = (o, key) => o.params.find((p) => p.key === key), send = (o, key, v) => param(o, key).send(v, ctx).map(hex);
const UNITS = [['PSR-230', psr230, U230, 229, 8], ['PSR-280', psr280, U280, 246, 11], ['PSR-350', psr350, U350, 608, 15]];

for (const [name, def, U, count, per] of UNITS) {
  test(`${name}: its lists and pages`, () => {
    assert.equal(U.list.length, count); assert.equal(new Set(U.list.map(([v]) => v)).size, count); assert.ok(U.list.every(([, t]) => t.trim() && t.length < 32)); assert.equal(U.rows.length, 16 * per);
    assert.equal(def.objects.length, 2); assert.ok(U.list.some(([v]) => v === 0) && U.list.some(([v]) => v === 127 << 14)); for (const l of [T.REVERBS, T.CHORUSES, T.DSPS]) assert.equal(new Set(l.map(([v]) => v)).size, l.length);
  });
  test(`${name}: a change of each setting arrives in the demo unit`, () => {
    const sim = def.simulate(), u = sim.unit, put = (o, key, v) => { for (const m of param(o, key).send(v, ctx)) sim.handle(m); }, at = { volume: 7, expression: 11, pan: 10, reverb: 91, chorus: 93, dsp: 94, brightness: 74, resonance: 71, attack: 73, release: 72 };
    for (const r of U.rows) {
      const v = r.options ? r.options.at(-7 * (r.options.length > 7))[0] : (r.max ?? 127) - 3; put(U.channels, r.key, v); const p = u.parts[r.c];
      assert.equal(r.what === 'voice' ? p.voice : r.what === 'cc' ? p[at[r.key.replace(/\d+$/, '')]] : r.what === 'dry' ? p.dry : p.rpn[r.n], v, r.key);
    }
    for (const r of U.effectRows) { const v = r.options ? r.options.at(-1)[0] : 99; put(U.effects, r.key, v); assert.equal(u[r.key], v, r.key); }
  });
  test(`${name}: "GM on" leaves what the pages then show`, () => {
    const sim = def.simulate(); sim.unit.parts[2][7] = 3; let data = null; const sent = []; U.channels.actions[0].run({ send: (m) => { sent.push(m); sim.handle(m); }, setData: (d) => { data = d; } });
    assert.equal(hex(sent[0]), 'f0 7e 7f 09 01 f7'); assert.equal(param(U.channels, 'volume2').get(data), 100); assert.equal(sim.unit.parts[2][7], 100); assert.equal(param(U.channels, 'voice9').get(data), 127 << 14); assert.equal(param(U.channels, 'coarse5').get(data), 64);
  });
}

test('PSR-230: panel voices, General MIDI voices, its reverbs', () => {
  const ch = U230.channels, fx = U230.effects, d = ch.init(); assert.deepEqual(send(ch, 'voice3', (1 << 21) | 5), ['f0 43 76 1b 03 01 f7', 'c3 05']); assert.deepEqual(send(ch, 'voice3', 5), ['f0 43 76 1b 03 00 f7', 'b3 00 00', 'b3 20 00', 'c3 05']);
  assert.deepEqual(U230.list.slice(98, 102).map(([, t]) => t), ['Dark Moon', 'Drum Kit', 'GM Acoustic Grand Piano', 'GM Bright Acoustic Piano']); assert.deepEqual(send(fx, 'reverb', (5 << 7) | 1), ['f0 43 10 4c 02 01 00 05 01 f7']); assert.equal(param(ch, 'dsp0'), undefined);
  assert.equal(fx.receive(Uint8Array.of(0xf0, 0x43, 0x10, 0x4c, 2, 1, 0x40, 1, 0, 0xf7), fx.init(), ctx), null); assert.equal(psr230.skipOnSend([0xf0, 0x43, 0x73, 1, 0x14, 0xf7]), null); assert.equal(psr230.describe([0xf0, 0x43, 0x73, 1, 0x14, 0xf7]), 'Disk Orchestra on');
  param(ch, 'voice2').set(d, 7); param(ch, 'volume2').set(d, 9); let data; ch.actions[1].run({ data: d, send() {}, setData: (x) => { data = x; } }); assert.equal(param(ch, 'voice2').get(data), T.UNKNOWN); assert.equal(param(ch, 'volume2').get(data), 9);
});

test('PSR-280 / 350: the messages', () => {
  const [ch, fx] = [U280.channels, U280.effects];
  assert.deepEqual(send(ch, 'voice3', (112 << 7) | 5), ['b3 00 00', 'b3 20 70', 'c3 05']); assert.deepEqual(send(ch, 'dry3', 17), ['f0 43 10 4c 08 03 11 11 f7']); assert.deepEqual(send(ch, 'bend0', 12), ['b0 65 00', 'b0 64 00', 'b0 06 0c', 'b0 26 00', 'b0 65 7f', 'b0 64 7f']);
  assert.deepEqual(send(fx, 'reverb', (4 << 7) | 16), ['f0 43 10 4c 02 01 00 04 10 f7']); assert.deepEqual(send(fx, 'dsp', 74 << 7), ['f0 43 10 4c 02 01 40 4a 00 f7']); assert.deepEqual(send(fx, 'tuning', 133), ['f0 43 10 27 30 00 00 08 05 00 f7']); assert.deepEqual(send(fx, 'volume', 64), ['f0 7f 7f 04 01 00 40 f7']); assert.deepEqual(send(fx, 'volume', T.UNKNOWN), []);
  assert.equal(param(ch, 'brightness0'), undefined); assert.ok(param(U350.channels, 'brightness0')); assert.deepEqual(send(U350.channels, 'release4', 70), ['b4 48 46']);
});

test('PSR-280 / 350: the pages follow the unit and a reset', () => {
  const fx = U280.effects, got = (d, s) => fx.receive(Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16))), d, ctx); let d = got(fx.init(), 'f0 43 10 27 30 00 00 08 05 00 f7'); assert.equal(param(fx, 'tuning').get(d), 133); assert.equal(param(fx, 'tuning').format(133), '+5 cent');
  d = got(d, 'f0 43 13 4c 02 01 00 03 05 f7'); assert.equal(param(fx, 'reverb').get(d), 3 << 7); assert.equal(got(d, 'f0 43 10 4c 02 01 01 03 f7'), null); assert.equal(param(fx, 'reverb').get(got(d, 'f0 7e 7f 09 01 f7')), T.UNKNOWN);
  assert.equal(U280.channels.receive(Uint8Array.of(0xb0, 7, 5), U280.channels.init(), ctx), null); // its panel sounds, not the 16 channels
  assert.ok(psr280.skipOnSend([0xf0, 0x43, 0x73, 1, 6, 0, 9, 0xf7])); assert.equal(psr280.skipOnSend(T.GM_ON), null); assert.match(psr280.describe([0xf0, 0x43, 0x10, 0x4c, 2, 1, 0x20, 66, 17, 0xf7]), /Chorus: Chorus 1/);
});
