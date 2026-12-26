// Roland R-880 / GC-8: the program image, the messages, the connection, the page's parameters, files, the translator and
// demo mode. Both units' own programs in emulators check the same: tests/roland-r880-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import def, * as R from '../js/devices/defs/roland-r880.js';
import * as C from '../js/devices/defs/roland-r880-common.js';

const { params, sendParam, libraryItems, describe, U } = R._test;
const [program, unit, gc] = def.objects;
const P = (k) => params.find((p) => p.key === k);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const text = (d, k) => { const p = view(P(k), d); return formatParam(p, readParam(d, p)); };
const change = (d, k, v) => { writeShown(d, P(k), v, {}); const m = sendParam(P(k), v, d, {}); return typeof m[0] === 'number' ? [m] : m; };

test('R-880: messages with the sum of Roland, on the MIDI channel', () => {
  assert.equal(hex(C.dat([1, 0x61, 0], [90, 0], 15)), 'f0 41 0f 1b 42 01 61 00 5a 00 44 f7');
  assert.equal(hex(C.rqd([0, 0, 0x12], 65, 0)), 'f0 41 00 1b 41 00 00 12 00 00 41 2d f7');
  assert.deepEqual(C.parse(C.dat([1, 0x61, 0], [90, 0], 15)), { dev: 15, op: 0x42, addr: [1, 0x61, 0], data: [90, 0] });
  assert.equal(C.parse([0xf0, 0x41, 0, 0x1b, 0x42, 1, 2, 3, 4, 5, 0xf7]), null, 'a wrong sum');
});

test('R-880: the number formats of the unit', () => {
  const f = C.FORMAT;
  assert.deepEqual([f.hz.put(500), f.hz.put(116), f.hz.put(5083), f.ms.put(1290)], [[0, 50, 0], [60, 11, 0], [30, 8, 5], [0, 29, 1]]);
  assert.deepEqual([f.level.put(-385), f.tap.put(-20), f.hundredth.put(1050), f.degree.put(270)], [[50, 38, 1], [20, 1], [50, 10], [70, 2]]);
  for (const [k, list] of [['hz', [20, 507, 20000]], ['ms', [0, 7, 8000]], ['level', [-1000, -1, 0, 999]], ['tap', [-100, 0, 100]], ['tenth', [1, 400]]]) for (const v of list) assert.equal(f[k].get(f[k].put(v)), v, `${k} ${v}`);
});

test('R-880: the connection of an algorithm, block by block', () => {
  const d = R.initial();
  const from = (i) => C.sourceOf(d, i);
  assert.deepEqual(['M1.a', 'M1.b', 'EQ1', 'EQ2', 'ER1', 'AP1', 'RV1.a', 'M5.a', 'M5.b', 'M7.a', 'M7.b', 'M2.a', 'M3.a', 'O1.a', 'O4.a'].map(from), ['INA', 'INB', 'M1', 'M1', 'EQ1', 'PD1', 'AP1', 'ER1.L', 'RV1.L', 'RV1.R', 'ER1.R', 'M5', 'M7', 'M2', 'M3']);
  change(d, 'io', 3); assert.deepEqual(['EQ1', 'EQ2', 'O1.a', 'O2.a', 'O3.a', 'O4.a'].map(from), ['INA', 'INB', 'M5', 'M7', 'M6', 'M8']);
  change(d, 'md1', C.NLR); assert.deepEqual(['AP1', 'ER1', 'RV1.a', 'O1.a'].map(from), ['EQ1', 'AP1', 'PD1', 'RV1.L']);
  assert.deepEqual(C.dspModes(d), [1, 1], 'Tandem: both blocks');
  change(d, 'md2', C.PLATE); assert.deepEqual(C.dspModes(d), [1, 4]);
  change(d, 'dyn2', C.COMP); assert.deepEqual(['M10.a', 'K2', 'ER2'].map(from), ['EQ2', 'EQ2', 'M10']);
  // the 96 numbers and back
  const x = new Uint8Array(C.SIZE); C.readConnection(x, C.connection(d));
  assert.deepEqual(C.INPUTS.map((i) => C.sourceOf(x, i)), C.INPUTS.map(from));
  assert.equal(C.connection(d).length, 96);
});

test('R-880: a chorus and a delay in the signal path, and out again', () => {
  const d = R.initial(), was = hex(d);
  R.insert(R.insert(d, 'CR1', 'EQ1'), 'DL1', 'CR1.1');
  assert.deepEqual([C.sourceOf(d, 'CR1'), C.sourceOf(d, 'DL1'), C.sourceOf(d, 'ER1')], ['EQ1', 'CR1.1', 'DL1']);
  assert.ok(R._test.path(d).join().includes('Chorus 1,Delay 1'));
  R.remove(R.remove(d, 'CR1'), 'DL1');
  assert.equal(hex(d), was);
});

test('R-880: types and sizes are numbers of the delay tables; a longer diffusion delay is cut to the room there is', () => {
  const d = R.initial();
  change(d, 'type1', 0); change(d, 'size1', 9); assert.equal(hex(C.seg(d, '51', 0, 3)), '00 24 25');
  change(d, 'dd1', 1490 - 50); const m = change(d, 'size1', 15);
  assert.equal(text(d, 'size1'), '80 m'); assert.equal(readParam(d, P('dd1')), 560);
  assert.equal(hex(m[0]), hex(C.dat([1, 0x23, 0], [0, 0, 0, 0], 0)), 'the old delay away first');
  change(d, 'rv1', 1); assert.equal(text(d, 'size1'), '51 m'); assert.equal(C.tapOf(d, 1), 1);
  change(d, 'type1', 2); assert.equal(hex(C.seg(d, '51', 0, 3)), '01 74 75'); assert.equal(C.seg(d, '43')[0], 0, 'Garage: the other tone');
  change(d, 'rv1', 0); assert.equal(C.spaceOf(d, 1).type, 1, 'Stack has no Garage');
  change(d, 'md1', C.PLATE); change(d, 'plate1', 3); assert.equal(hex(C.seg(d, '51', 0, 3)), '00 5c 5d');
  assert.deepEqual([text(d, 'dd1'), text(d, 'dl1')], ['12.9 ms', '100 %']);
});

test('R-880: Tandem sends each value to both blocks, the second with its own tables', () => {
  const d = R.initial(), m = change(d, 'ed1', 44);
  assert.deepEqual(m.map((x) => hex(C.parse(x).addr)), ['01 42 00', '01 42 01']);
  const x = C.linked(d); assert.deepEqual(C.seg(x, '51'), [0, 0x64, 0x65, 0, 0x66, 0x67]);
  assert.ok(view(P('ed2'), d).hidden); assert.ok(!view(P('eo2'), d).hidden, 'the offset of block 2 stays its own');
  change(d, 'md2', C.REVERB); assert.equal(change(d, 'ed1', 45).length, 1); assert.ok(!view(P('ed2'), d).hidden);
});

test('R-880: SubRev follows the main reverb while both are the same', () => {
  const d = R.initial();
  change(d, 'rt1', 300); assert.equal(readParam(d, P('srt1')), 300);
  change(d, 'srt1', 100); change(d, 'rt1', 400); assert.equal(readParam(d, P('srt1')), 100);
});

test('R-880: texts', () => {
  const d = R.initial();
  change(d, 'dyn1', C.GATE_A); change(d, 'gt1', 40); assert.equal(text(d, 'gt1'), '40 (0.0 dB)');
  change(d, 'ga1', 50); assert.equal(text(d, 'ga1'), '50 (1.5 ms)');
  change(d, 'dyn1', C.COMP); change(d, 'cr31', 4); assert.equal(text(d, 'cr31'), '25.0:1');
  assert.equal(text(d, 'rt1'), '2.50 s'); assert.equal(text(d, 'm5a'), '+70.0 %'); assert.equal(text(d, 'eq1hf'), '6000 Hz');
});

test('R-880: every starting point is in range, and a file gives it back with its name', () => {
  for (const [label, make] of R.STARTS) {
    const d = make();
    for (const p of params) { const q = view(p, d); if (q.hidden) continue; const v = readParam(d, p); if (q.options) assert.ok(q.options.some(([x]) => x === v), `${label} ${p.key} ${v}`); else assert.ok(v >= q.min && v <= q.max, `${label} ${p.key} ${v}`); }
    const syx = program.toSyx(d, {}), msgs = []; for (const b of syx) { if (b === 0xf0) msgs.push([]); msgs.at(-1).push(b); }
    assert.ok(syx.every((b) => b < 0x80 || b === 0xf0 || b === 0xf7));
    assert.equal(hex(program.fromSyx(msgs)), hex(d));
    // the messages alone: the same program for the unit
    const e = program.fromSyx(msgs.slice(1)); assert.equal(hex(C.whole(e).flat()), hex(C.whole(d).flat()), label);
    assert.deepEqual([e[C.MD1], e[C.MD2], e[C.IO]], [d[C.MD1], d[C.MD2], d[C.IO]], label);
    const items = libraryItems([...msgs, ...msgs.slice(1)]); assert.equal(items.length, 2); assert.equal(items[0].name, program.name(d));
    assert.ok(msgs.slice(1).every((x) => /^R-880 /.test(describe(x)) && def.recognise(x)));
  }
});

test('R-880: the translator', () => {
  const d = R.initial('MY HALL'), c = program.toCommon(d);
  assert.equal(c.effects.reverb.type, 'Hall'); assert.equal(c.effects.reverb.seconds, 2.5);
  assert.equal(hex(program.fromCommon(c).data), hex(d));
  const x = program.fromCommon({ name: 'Other', effects: { reverb: { type: 'Plate 1', seconds: 1.5, preDelayMs: 30 }, delay: { ms: 900, feedback: 0.4, level: 0.5 }, eq: { bands: [{ name: 'LOW', kind: 'lowshelf', hz: 100, gain: -3 }] }, phaser: {} } });
  assert.equal(x.data[C.MD1], C.PLATE); assert.equal(text(x.data, 'rt1'), '1.50 s'); assert.equal(text(x.data, 'dt1'), '400.0 ms'); assert.equal(text(x.data, 'eq1lg'), '-3.0 dB');
  assert.deepEqual(x.report.dropped, ['Effect phaser']); assert.equal(program.name(x.data), 'Other');
});

test('R-880: the unit page reads what the unit can send, in demo mode', async () => {
  const sim = def.simulate(), api = { ctx: {}, queue: [], send(m) { this.queue = sim.handle(m); }, async request(m, match, decode) { this.send(m); const r = this.queue.find(match); assert.ok(r, `an answer to ${describe(m)}`); return decode(r); } };
  const d = await unit.fetch(api), t = (k) => { const p = view(unit.params.find((q) => q.key === k), d); return formatParam(p, readParam(d, p)); };
  assert.equal(d.length, U.size); assert.deepEqual([t('version'), t('date'), t('drate'), t('dlock'), t('error')], ['2.00', '1990-04-10 12:00', '48 kHz', 'Locked', 'No error']);
  assert.equal(hex(unit.sendParam({ key: 'mute' }, 1, d, { channel: 2 })), hex(C.dat([0, 0, 5], [1], 2)));
});

test('GC-8: the program change table and the clock', () => {
  const sim = def.simulate(), d = gc.init(), p = gc.params.find((q) => q.key === 'pc65');
  p.set(d, 128 + 9); d[256] = 3;
  assert.equal(formatParam(p, readParam(d, p)), 'Card 10');
  assert.equal(hex(gc.sendParam(p, 0, d)), 'f0 41 03 1c 12 02 00 09 01 74 f7');
  gc.sendAll.build(d).forEach((m) => sim.handle(m)); assert.equal(hex(sim.state.table.slice(0, 256)), hex(d.slice(0, 256)));
  assert.equal(hex(gc.fromSyx(gc.sendAll.build(d)).slice(0, 257)), hex(d.slice(0, 257)));
  assert.deepEqual(gc.sendParam(gc.params[0], 0, d), []);
});
