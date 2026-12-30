// Boss SDE-3000D: the address map of its MIDI Implementation, the pages and the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import { connect } from './helpers/roland-ckp.js';
import def, { memoryName } from '../js/devices/defs/boss-sde3000d.js';

const T = def._test, ctx = { deviceId: 0x10, data: {}, names: {}, loaded: new Set(), settings: {} }, [mem, sys] = def.objects, par = (o, key) => o.params.find((p) => p.key === key), u8 = (x) => Uint8Array.from(x);
const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' '), body = (m) => hex(m.slice(7, -2));
/** Writes a value, returns what is sent: address and data in hex. */
const send = (o, d, key, v) => { const p = par(o, key); writeParam(d, p, v); const m = p.send(v, ctx, d); return (Array.isArray(m[0]) ? m : [m]).map(body); };

test('the memories have the addresses of the document', () => {
  assert.deepEqual([0, 1, 2, 99].map((i) => hex([...parseDt1(u8(T.store(i, mem.init(), ctx)[0]), T.MODEL).addr])), ['20 10 00 00', '20 20 00 00', '20 30 00 00', '2c 40 00 00']);
  assert.deepEqual([0, 3, 4, 7, 8, 99].map(memoryName), ['A.01', 'A.04', 'B.01', 'B.04', 'C.01', 'C.92']);
  assert.deepEqual(T.play(mem.init(), ctx).map((m) => [hex(m.slice(7, 11)), m.length - 13]), [['20 00 00 00', 70], ['20 00 10 00', 42], ['20 00 20 00', 112]]);
  assert.deepEqual(T.sendSystem(sys.init(), ctx).map((m) => [hex(m.slice(7, 11)), m.length - 13]), [['00 00 00 00', 125], ['00 00 10 00', 54], ['10 00 00 00', 128]]);
});

test('every byte belongs to one setting', () => {
  for (const o of [mem, sys]) {
    const seen = new Map();
    for (const p of o.params) { if (/note[LR]$/.test(p.key)) continue; for (let i = 0; i < (p.nibbles ?? p.size ?? 1); i++) { assert.equal(seen.get(p.offset + i), undefined, `${p.key} ${p.offset + i}`); seen.set(p.offset + i, p.key); } }
    assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !seen.has(i)), []);
  }
});

test('settings go to the addresses of the document', () => {
  const d = mem.init(), s = sys.init();
  for (const [key, v, want] of [['bpm', 250, '20 00 00 01 0f 0a'], ['d1on', 0, '20 00 00 04 00'], ['d1timeL', 5001, '20 00 00 07 01 03 08 09'], ['d1fb', 99, '20 00 00 0f 63'], ['d1rate', 112, '20 00 00 10 70'], ['d1gain', 0, '20 00 00 16 00'], ['d1mod', 1, '20 00 00 1a 01'], ['d1eq', 2, '20 00 00 1c 02'],
    ['d2on', 1, '20 00 00 1d 01'], ['d2timeR', 100, '20 00 00 24 00 00 06 04'], ['d2fb', 5, '20 00 00 28 05'], ['d2filter', 1, '20 00 00 31 01'], ['d2eq', 1, '20 00 00 35 01'], ['d2out', 9, '20 00 00 37 09'], ['gain', 24, '20 00 00 3a 18'], ['d1offset', 198, '20 00 00 42 0c 06'],
    ['c2memory', 99, '20 00 10 0c 63'], ['c5hold2', 120, '20 00 10 19 78'], ['e2max', 99, '20 00 10 26 00 00 06 03'], ['a2on', 1, '20 00 20 0e 01'], ['a5hi', 100, '20 00 20 45 64'], ['a8lo', 7, '20 00 20 6e 07']]) assert.deepEqual(send(mem, d, key, v), [want], key);
  for (const [key, v, want] of [['c5pref', 1, '00 00 00 0c 01'], ['c1fn', 18, '00 00 00 0f 12'], ['e1min', 3, '00 00 00 29 00 00 00 03'], ['g7hold2', 1, '00 00 00 73 01'], ['fvCurve', 3, '00 00 00 7c 03'], ['sync', 3, '00 00 10 32 03'], ['cc0', 63, '00 00 10 06 3f'], ['cc43', 1, '00 00 10 31 01'], ['map127', 8, '10 00 00 7f 08']]) assert.deepEqual(send(sys, s, key, v), [want], key);
  assert.equal(par(sys, 'cc0').options.at(-1)[1], 'CC 95'); assert.equal(par(sys, 'cc0').options[32][1], 'CC 64'); assert.equal(par(mem, 'a1source').options.length, 80);
});

test('times: milliseconds or notes, twice as long with Time x2, one time while they are linked', () => {
  const d = mem.init(), L = par(mem, 'd1timeL'), R = par(mem, 'd1timeR'), note = par(mem, 'd1noteL'), dyn = (p) => p.dynamic(d, ctx);
  assert.deepEqual([L.format(5005), L.parse('500.5'), L.parse('1.2 s'), dyn(L).max, dyn(L).label, dyn(R).hidden], ['500.5 ms', 5005, 12000, 15000, 'Time', true]);
  writeParam(d, par(mem, 'd1x2'), 1); assert.equal(dyn(L).max, 30000); writeParam(d, L, 24000);
  writeParam(d, par(mem, 'd1x2'), 0); assert.equal(readParam(d, L), 15000); assert.equal(par(mem, 'd1x2').send(0, ctx, d).length, 2);
  writeParam(d, note, 4); assert.equal(dyn(L).hidden, true); assert.equal(T.nib(d, 7, 4), 30004); writeParam(d, note, 0); assert.equal(readParam(d, L), 2500, '1/8 at 120 BPM');
  writeParam(d, par(mem, 'd1link'), 2); assert.equal(par(mem, 'd1offset').dynamic(d).hidden, false); writeParam(d, par(mem, 'd1link'), 0); assert.equal(dyn(R).label, 'Right time');
});

test('the limits of a pedal follow its function', () => {
  const d = mem.init(), fn = par(mem, 'e1fn'), max = par(mem, 'e1max'); assert.equal(max.dynamic(d).hidden, true);
  for (const [v, top, text] of [[2, 30013, '1/1'], [6, 99, undefined], [10, 112, '1/16'], [14, 100, undefined]]) { writeParam(d, fn, v); const x = max.dynamic(d); assert.equal(x.max, top, `function ${v}`); assert.equal(x.format?.(top), text); }
  const a = mem.init(); writeParam(a, par(mem, 'a1on'), 1); assert.deepEqual([par(mem, 'a1max').dynamic(a).max, par(mem, 'a1max').dynamic(a).format(1)], [1, 'On']);
});

test('connecting reads the sound and the system; storing keeps a memory and copies the old one first', async () => {
  const { g, errors, api } = await connect(def, 'boss-sde3000d', 'SDE-3000D'); assert.deepEqual(errors, []);
  const a = api('memory'), d = await mem.slots.fetch(a, 2, 91), sim = g.transport.sim; assert.deepEqual([...sim.state.edit], [...d]); assert.equal(await mem.slots.fetchName(a, 2, 91), mem.name(d));
  T.put(d, 'd1fb', 77); for (const m of mem.slots.store(1, 3, g.ctx, d)) sim.handle(u8(m)); assert.equal(await mem.slots.stored(a, 1, 3, d), true); assert.equal(await mem.slots.stored(a, 1, 2, d), false);
  assert.deepEqual([...await sys.fetch(api('system'))], [...sim.state.system]); g.destroy();
});

test('files: whole memories come back, half ones do not', () => {
  const d = mem.init(); T.put(d, 'd2out', 12); const msgs = T.store(9, d, ctx).map(u8);
  const [x, ...rest] = def.libraryItems([...msgs, ...T.sendSystem(sys.init(), ctx).map(u8)]); assert.equal(x.label, 'Memory C.02'); assert.deepEqual([...x.data], [...d]); assert.deepEqual(rest.map((y) => y.label), ['System']);
  assert.equal(def.libraryItems(msgs.slice(0, 2)).length, 0); assert.deepEqual([...mem.fromSyx(msgs)], [...d]);
  assert.match(def.skipOnSend(u8([0xf0, 0x41, 0x10, 1, 5, 1, 0x12, 0x7f, 0, 0, 0, 0, 1, 0xf7])), /address|damaged/);
});

test('sounds go to other units and back', () => {
  const d = T.fit(mem.init()), c = mem.toCommon(d); assert.deepEqual([c.effects.delay.ms, c.effects.delay2], [500, undefined]); assert.deepEqual([...mem.fromCommon(c).data], [...d]);
  const x = mem.fromCommon({ effects: { delay: { type: 'Delay', ms: 2000, feedback: 0.5, level: 1 }, chorus: { type: 'Chorus', rate: 0.5, depth: 1, level: 1 }, reverb: { type: 'Hall', level: 1 } } });
  assert.deepEqual(['d1on', 'd1x2', 'd1timeL', 'd1out', 'd1mod', 'd1depth'].map((k) => T.get(x.data, k)), [1, 1, 20000, 99, 1, 99]); assert.ok(x.report.dropped.includes('Reverb'));
});
