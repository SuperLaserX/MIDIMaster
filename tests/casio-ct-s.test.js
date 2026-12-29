// Casio CT-S500 and CT-S1000V against Casio's MIDI Implementation (docs/devices/casio-ct-s500.md): the messages and tables as printed, and the
// demo unit behind them. Nothing here was checked on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import s500 from '../js/devices/defs/casio-ct-s500.js';
import s1000 from '../js/devices/defs/casio-ct-s1000v.js';
import { CHORUS, DELAY, LYRIC, REVERB, newState } from '../js/devices/defs/casio-ct-s.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const T = s1000._test, obj = (def, k) => def.objects.find((o) => o.key === k), hex = (m) => m.map((x) => x.toString(16).padStart(2, '0')).join(' ').toUpperCase();
const sent = (def, o, key, v, d = obj(def, o).init()) => { const x = obj(def, o), p = x.params.find((q) => q.key === key); assert.ok(p, key); writeParam(d, p, v); return x.sendParam(p, v, d).map(hex); };

test('CT-S: tones, controllers and tuning as the document prints them', () => {
  const d = obj(s500, 'channels').init();
  assert.deepEqual(sent(s500, 'channels', 'own3', 0, d), [], 'the tone of the unit stays until one is chosen');
  assert.deepEqual(sent(s500, 'channels', 'msb3', 5, d), ['B2 00 05', 'B2 20 00', 'C2 00']);
  assert.deepEqual(sent(s500, 'channels', 'follow3', 1, d), ['B2 00 05', 'B2 20 40', 'C2 00']);
  assert.deepEqual(sent(s500, 'channels', 'lsb3', 1, d), ['B2 00 05', 'B2 20 41', 'C2 00']);
  for (const [cc, v] of [[7, 1], [10, 2], [11, 3], [5, 4], [71, 5], [72, 6], [73, 7], [74, 8], [76, 9], [77, 10], [78, 11], [91, 12], [93, 13], [94, 14]]) assert.deepEqual(sent(s500, 'channels', `cc${cc}_16`, v), [hex([0xbf, cc, v])]);
  assert.deepEqual(sent(s500, 'channels', 'cc65_1', 1), ['B0 41 7F']);
  assert.deepEqual(sent(s500, 'channels', 'bend1', 24), ['B0 64 00', 'B0 65 00', 'B0 06 18', 'B0 26 00', 'B0 64 7F', 'B0 65 7F']);
  assert.deepEqual(sent(s500, 'channels', 'coarse1', 0x28).slice(0, 3), ['B0 64 02', 'B0 65 00', 'B0 06 28']);
  // table 14.6, transmit values, low byte first
  for (const [hz, l, m] of [[415.5, 0x43, 0], [415.6, 0x65, 0], [415.7, 7, 1], [415.8, 0x29, 1], [439.8, 0x40, 0x3f], [439.9, 0x60, 0x3f], [440, 0, 0x40], [440.1, 0x20, 0x40], [440.2, 0x40, 0x40], [465.6, 0x54, 0x7e], [465.7, 0x73, 0x7e], [465.8, 0x11, 0x7f], [465.9, 0x30, 0x7f]]) {
    assert.deepEqual(sent(s500, 'channels', 'sys_tune', Math.round(hz * 10)), [hex([0xf0, 0x7f, 0x7f, 4, 3, l, m, 0xf7])], `${hz} Hz`);
    assert.equal(T.tuneOf((m << 7) | l), Math.round(hz * 10));
  }
});

test('CT-S: effects, registration and the vocal synthesis', () => {
  assert.deepEqual([REVERB.length, CHORUS.length, DELAY.length], [26, 13, 16]);
  assert.deepEqual(sent(s500, 'channels', 'sys_type00', 0x16), ['F0 44 7E 7F 7F 04 00 00 00 00 16 F7']);
  assert.deepEqual(sent(s500, 'channels', 'sys_type12', 0x13), ['F0 44 7E 7F 7F 04 02 00 00 05 13 F7']);
  assert.deepEqual(sent(s500, 'channels', 'sys_time', 9), ['F0 7F 7F 04 05 01 01 01 01 01 01 09 F7']);
  assert.deepEqual(sent(s500, 'channels', 'sys_toReverb', 9), ['F0 7F 7F 04 05 01 01 01 01 02 04 09 F7']);
  for (const [bpm, t] of [[20, '01 37 0D 40'], [21, '01 2E 31 36'], [22, '01 26 3A 68'], [23, '01 1F 1C 37'], [158, '00 17 16 62'], [159, '00 17 04 0E'], [160, '00 16 71 58'], [161, '00 16 5F 3E'], [162, '00 16 4D 42'], [252, '00 0E 44 0F'], [253, '00 0E 3C 62'], [254, '00 0E 35 3C'], [255, '00 0E 2E 1E']])
    assert.deepEqual(sent(s1000, 'lyric', 'speed', bpm), [`F0 44 7E 7F 7F 06 01 00 02 00 ${t} F7`], `${bpm} BPM`);
  const d = obj(s1000, 'lyric').init(); sent(s1000, 'lyric', 'fix', 1, d);
  assert.deepEqual(sent(s1000, 'lyric', 'syllable', 4, d), ['F0 44 7E 7F 7F 06 00 00 02 00 01 04 F7']);
  assert.deepEqual(sent(s1000, 'lyric', 'v18', 6), ['F0 44 7E 7F 7F 06 02 00 03 00 00 12 06 F7']);
  assert.deepEqual(sent(s1000, 'lyric', 'v16', 1), ['F0 44 7E 7F 7F 06 02 00 03 00 00 10 7F F7']);
  assert.equal(obj(s500, 'lyric'), undefined); assert.match(s500.skipOnSend(Uint8Array.from([0xf0, 0x44, 0x7e, 0x7f, 0x7f, 6, 0, 0, 0, 0, 1, 0xf7])), /CT-S1000V/);
});

test('CT-S: recall goes to the bank and area chosen, and the page follows no tone from it', async () => {
  const out = [], act = obj(s500, 'channels').actions[0]; await act.run({ form: async () => ({ bank: '15', area: '3' }), send: (m) => out.push(...m) });
  assert.deepEqual(out.map(hex), ['F0 44 7E 7F 7F 07 00 00 00 0F 03 F7']);
  const st = newState(), d = T.init(); for (const m of [[0xb0, 0, 0x74], [0xb0, 32, 2]]) T.take(m, d, st); assert.equal(T.take([0xc0, 1], d, st), null);
});

test('CT-S: every value of every setting arrives in the demo unit, and comes back into the page', () => {
  for (const def of [s500, s1000]) for (const o of def.objects) {
    const ctx = { data: {} }; let n = 0;
    for (const p of o.params) {
      const d = o.init(); if (o.key === 'channels') { for (const q of o.params) if (q.what === 'own') writeParam(d, q, 1); } else d[2] = 1;
      const r = paramRange(p, d), values = p.options ? p.options.map((x) => x[0]) : [r.min, Math.floor((r.min + r.max) / 2), r.max];
      for (const v of values) {
        writeParam(d, p, v); if (p.what?.startsWith('type') && v === 127) { assert.deepEqual(o.sendParam(p, v, d), []); continue; } if (p.what === 'own' && !v) continue;
        const sim = def.simulate(); let page = o.init();
        for (const m of o.sendParam(p, v, d)) { assert.ok(m.every((x, i) => x < 128 || i === 0 || i === m.length - 1)); sim.handle(Uint8Array.from(m)); page = o.receive(Uint8Array.from(m), page, ctx) ?? page; }
        assert.equal(readParam(sim.state[o.key], p), v, `${o.key} ${p.key} ${v}`); assert.equal(readParam(page, p), v); assert.ok(formatParam(p, v, d)); n++;
      }
    }
    assert.ok(n > 30);
  }
});

test('CT-S: Send all makes the unit the same as the page, and leaves tones and effect types that nobody chose', () => {
  for (const def of [s500, s1000]) for (const o of def.objects) {
    const d = o.init(); let k = 1; for (const p of o.params) if (!(p.ch > 7 && ['own', 'msb', 'lsb', 'prog', 'follow'].includes(p.what))) { const r = paramRange(p, d); writeParam(d, p, p.what === 'own' ? 1 : p.options ? p.options[k++ % p.options.length][0] : r.min + (k++ * 7) % (r.max - r.min + 1)); }
    const sim = def.simulate(); for (const m of o.sendAll.build(d)) sim.handle(Uint8Array.from(m));
    for (const p of o.params) { if (['msb', 'lsb', 'prog', 'follow'].includes(p.what) && !d[p.ch * 24]) continue; if (p.key === 'syllable' && !d[2]) continue; assert.equal(readParam(sim.state[o.key], p), readParam(d, p), p.key); }
  }
  const msgs = T.allMsgs(T.init()); assert.ok(!msgs.some((m) => (m[0] & 0xf0) === 0xc0 || m[1] === 0x44));
});

test('CT-S: Head Library', () => {
  const o = obj(s1000, 'channels'), d = o.init(); writeParam(d, o.params.find((p) => p.key === 'cc7_4'), 20);
  assert.deepEqual(obj(s500, 'channels').fromCommon(o.toCommon(d)).data, d, 'one model to the other');
  const c = o.toCommon(d); delete c.extra; assert.equal(readParam(o.fromCommon(c).data, o.params.find((p) => p.key === 'cc7_4')), 20);
  const l = obj(s1000, 'lyric'), v = l.init(); v[0] = 1; assert.deepEqual(l.fromCommon(l.toCommon(v)).data, v); assert.equal(LYRIC.length, v.length);
});
