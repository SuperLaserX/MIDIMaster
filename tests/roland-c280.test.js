// Roland C-280 (roland-c280.js), from its MIDI Implementation: the messages as printed, the demo unit, files and the library. No unit was there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T } = await import('../js/devices/defs/roland-c280.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { identityTakes } = await import('../js/devices/identify.js');

const o = def.objects[0], P = (k) => o.params.find((p) => p.key === k), u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const send = (k, v, d, ctx) => { writeParam(d, P(k), v); return P(k).send(v, ctx, d); };

test('the messages are those of the document', () => {
  const d = o.init(), c1 = { channel: 0 }, c4 = { channel: 3 };
  assert.equal(hex(send('reverb', 0x40, d, c1)), 'f041001a120002403ef7'); assert.equal(hex(send('baroque', 1, d, c1)), 'f041001a1201057f7bf7');
  writeParam(d, P('root'), 9); assert.equal(hex(send('temperament', 4, d, c4)), 'f041031a1200054932f7'); // Werckmeister in A
  assert.deepEqual(send('tone', 48, d, c4), [0xc3, 48]);
  d[T.A.stops] = d[T.A.stops + 1] = 0; send('stop1', 1, d, c1); send('stop8', 1, d, c1); assert.equal(hex(send('stop5', 1, d, c1)), 'f041001a1201230a0151f7');
  assert.deepEqual(send('tune', (0x45 << 7) | 3, d, c1), [[0xb0, 0x65, 0], [0xb0, 0x64, 1], [0xb0, 6, 0x45], [0xb0, 0x26, 3], [0xb0, 0x64, 0x7f], [0xb0, 0x65, 0x7f]]);
  assert.equal(P('tune').format((0x45 << 7) | 3), '442.0 Hz'); assert.equal(P('tune').format((0x3a << 7) | 0x7a), '438.0 Hz');
});

test('the page follows the panel on its own channel', () => {
  const ctx = { channel: 2 }; let d = o.init(); const take = (...m) => { const x = o.receive(u8(m), d, ctx); if (x) d = x; return !!x; };
  assert.ok(take(0xf0, 0x41, 2, 0x1a, 0x12, 1, 0x23, 0x0c, 0x05, 0x4b, 0xf7)); assert.deepEqual(['stop1', 'stop3', 'stop4', 'stop8', 'stop2'].map((k) => readParam(d, P(k))), [1, 1, 1, 1, 0]);
  assert.ok(take(0xf0, 0x41, 2, 0x1a, 0x12, 0, 5, 0x7b, 0x00, 0xf7)); assert.deepEqual([readParam(d, P('temperament')), readParam(d, P('root'))], [7, 11]);
  assert.ok(take(0xc2, 32)); assert.equal(d[T.A.tone], 32); assert.ok(!take(0xc2, 7)); assert.ok(!take(0xc1, 0)); assert.ok(take(0xb2, 11, 99)); assert.equal(d[T.A.expression], 99);
  for (const m of [[0x65, 0], [0x64, 1], [6, 0x5f], [0x26, 0x7f], [0x64, 127], [0x65, 127]]) take(0xb2, ...m); assert.equal(readParam(d, P('tune')), (0x5f << 7) | 0x7f); assert.ok(!take(0xb2, 6, 0x30), 'after the null number');
  assert.ok(!take(0xf0, 0x41, 2, 0x42, 0x12, 0x40, 0, 4, 1, 0x3b, 0xf7));
});

test('a whole send arrives in the demo unit; files and the library bring it back', () => {
  let s = 3; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let k = 0; k < 30; k++) {
    const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); d[T.A.type] = 0;
    const sim = def.simulate(), msgs = o.sendAll.build(d, { channel: 0 }); for (const m of msgs) sim.handle(u8(m)); assert.equal(hex(sim.state.data), hex(d));
    assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d)); const f = u8(o.toSyx(d, { channel: 5 })); const parts = []; for (let i = 0; i < f.length;) { let e = i; if (f[i] === 0xf0) e = f.indexOf(0xf7, i) + 1; else while (e < f.length && f[e] !== 0xf0) e++; parts.push(f.slice(i, e)); i = e; } assert.equal(hex(o.fromSyx(parts)), hex(d));
    assert.equal(hex(o.fromCommon(o.toCommon(d), o.init()).data), hex(d));
  }
  assert.equal(o.fromSyx([u8([0xc0, 1])]), null, 'a program change alone is no C-280 file');
  assert.ok(identityTakes({ sysex: '41' }, def, def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
});

test('names and sounds of other instruments', () => {
  const d = o.init(); assert.equal(o.name(d), "Principal 8'"); d[T.A.type] = 1; assert.equal(o.name(d), "Diapason 8'"); assert.equal(P('stop7').dynamic(d).label, 'Mixture IV'); d[T.A.tone] = 3; assert.equal(o.name(d), 'Choir');
  const r = o.fromCommon({ kind: 'patch', osc: [{ on: true, wave: 'saw', coarse: 0, level: 1 }, { on: true, wave: 'sine', coarse: 12, level: 1 }, { on: true, wave: 'rom:Choir Aahs', level: 1 }], effects: { reverb: { type: 'hall', level: 1 } } }, o.init());
  assert.deepEqual([r.data[T.A.tone], r.data[T.A.stops], r.data[T.A.stops + 1], r.data[T.A.reverb]], [48, 8, 4, 127]);
});
