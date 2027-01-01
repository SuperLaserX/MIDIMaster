// Clavia Nord Electro 6 (clavia-nordelectro6*.js, clavia-nord-files.js): control changes, program changes and program files. Our own data only;
// clavia-nordelectro6-emu.test.js compares them with the unit's program 2.66.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf, programFile } from '../js/devices/defs/clavia-nordelectro6.js';
import * as D from '../js/devices/defs/clavia-nordelectro6-data.js';

const { P } = D, { init, recall, whole, SIZE, nameOf, withName, fits, fromFile } = def._test, [program] = def.objects, ctx = { channel: 2 };
const par = (k) => program.params.find((p) => p.key === k), seen = (k, d) => { const p = par(k); return { ...p, ...p.dynamic?.(d) }; };
const feed = (d, msgs, c = ctx) => msgs.reduce((x, m) => program.receive(m, x, c) ?? x, d);
/** Every value somewhere inside its range, no two neighbours alike. */
const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); } return d; };

test('a program file: the size of the unit, a sum that fits, and a refusal of all else', () => {
  assert.equal(P.size, 255); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [255, null, true]);
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 200)), /version/); assert.match(P.refuse(new Uint8Array(255)), /not a \.ne6p/);
  b[12] = 1; b[14] = 5; const back = fromFile(b, 'x/Two Hands.ne6p'); assert.deepEqual([nameOf(back), placeOf(par('program').get(back) - 1)], ['Two Hands', 'B:22']); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!/^old|^manuals$/.test(k)) assert.ok(keys.includes(k), k);
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f || p.max === 0xffffffff) continue; const d = mixed(9), before = Uint8Array.from(d), q = { ...p, ...p.dynamic?.(d) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2), p.max];
    const also = { split: ['manuals', 'focus'], type: ['pianoId'], model: ['pianoId'], variation: ['pianoId'], sample: ['sampleId'] }[p.key] ?? [];
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key && !also.includes(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  assert.equal(par('delRate').format(par('delRate').parse('400 ms')), '400 ms'); assert.deepEqual([par('high').format(60), par('decRel').format(0), par('decRel').parse('sustain')], ['+15.0 dB', 'Sustain', 0]); assert.ok(par('decRel').parse('decay 1 s') < 0 && par('decRel').parse('1 s') > 0);
  P.write(d, 'type', 3); assert.equal(seen('pianoEq', d).options[7][1], 'Soft + Treble + Brilliant');
});

test('every value of a setting with a control change goes out and comes back', () => {
  const all = Object.values(P.F).filter((f) => f.cc !== null); for (const f of all) { for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); } assert.equal(D.valueOf(f, 0), f.lo); }
  const own = all.filter((f) => !f.suffix.endsWith('L') && !f.suffix.startsWith('II')).map((f) => f.cc); assert.equal(new Set(own).size, own.length); assert.equal(own.length, 75);
});

test('Send brings another unit to the same settings, with one manual and with two', () => {
  for (const [split, focus] of [[0, 0], [1, 0], [5, 0], [5, 1], [7, 1]]) {
    const d = mixed(split + 3); par('split').set(d, split); if (split > 4) P.write(d, 'focus', focus); const msgs = whole(d, 2), got = feed(init(), msgs);
    assert.ok(msgs.every((m) => [0xb2, 0xc2].includes(m[0]) && m.slice(1).every((b) => b >= 0 && b < 128))); assert.equal(P.read(got, 'focus'), focus); assert.equal(P.read(got, 'manuals'), split > 4 ? 3 : 1);
    for (const k of ['type', 'model', 'variation', 'sample']) assert.equal(P.read(got, k), P.read(d, k), k);
    for (const f of Object.values(P.F)) if (f.cc !== null && (split > 4 || !f.suffix.endsWith('L'))) assert.equal(P.read(got, f.key), P.read(d, f.key), `${split} ${f.key}`);
  }
});

test('the lower manual comes into focus first; without Dual Organ it gets nothing', () => {
  const d = init(), out = (k, v, x = d) => { par(k).set(x, v); return program.sendParam(par(k), v, x, ctx); }; assert.deepEqual(out('bar1IL', 0), []); assert.deepEqual(out('split', 5), [[0xb2, 3, 91], [0xb2, 8, 0]]);
  assert.deepEqual(out('bar1IL', 0), [[0xb2, 8, 127], [0xb2, 16, 0]]); assert.equal(P.read(d, 'focus'), 1); assert.deepEqual(out('bar1IL', 8), [[0xb2, 16, 127]]); assert.deepEqual(out('organOctU', 6), [[0xb2, 8, 0], [0xb2, 12, 127]]); assert.deepEqual(out('trans', 2), []);
  assert.deepEqual(out('organOn', 0), [[0xb2, 9, 0]]); assert.equal(program.receive([0xb3, 9, 9], d, ctx), null);
  const got = feed(init(), [[0xb2, 3, 91], [0xb2, 8, 127], [0xb2, 15, 127], [0xb2, 16, 0], [0xb2, 11, 9]]); assert.deepEqual([P.read(got, 'manuals'), P.read(got, 'presetL'), P.read(got, 'bar1IIL'), P.read(got, 'bar1IL'), P.read(got, 'bar1IU'), got[par('pedal').offset]], [3, 1, 0, 8, 8, 9]);
});

test('programs, Live programs, pianos and samples by number', () => {
  assert.deepEqual([placeOf(0), placeOf(16), placeOf(415)], ['A:11', 'B:11', 'Z:44']); assert.deepEqual(recall(129, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(424, 2), [[0xb2, 0, 6], [0xb2, 32, 0], [0xc2, 7]]); assert.deepEqual([recall(0, 2), recall(425, 2)], [[], []]);
  for (const n of [1, 128, 129, 416, 417, 424]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
  const d = init(); P.write(d, 'pianoId', 5); par('type').set(d, 2); par('variation').set(d, 1); par('model').set(d, 4); assert.equal(P.read(d, 'pianoId'), 0); assert.deepEqual(program.sendParam(par('model'), 4, d, ctx), [[0xb2, 0, 3], [0xb2, 32, 2], [0xc2, 24]]);
  par('sample').set(d, 250); assert.deepEqual(program.sendParam(par('sample'), 250, d, ctx), [[0xb2, 0, 4], [0xb2, 32, 2], [0xc2, 50]]); const got = feed(init(), [[0xb2, 0, 3], [0xb2, 32, 2], [0xc2, 24], [0xb2, 0, 4], [0xb2, 32, 2], [0xc2, 50]]); assert.deepEqual(['type', 'variation', 'model', 'sample'].map((k) => P.read(got, k)), [2, 1, 4, 250]);
  assert.equal(program.receive([0xc2, 100], feed(init(), [[0xb2, 0, 4]]), ctx), null);
});

test('files: a program, a Live program, a bundle of the wrong kind, a refusal', async () => {
  let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.ne6p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); assert.equal(P.read(a.data, 'bar3IIL'), P.read(d, 'bar3IIL')); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.ne6p']);
  const live = Uint8Array.from(programFile(d)); live[11] = 0x6c; a = api(new File([live], 'Live 1.ne6l')); await act('Open file')(a); assert.equal(par('program').get(a.data), 0); assert.equal(P.read(a.data, 'freq'), P.read(d, 'freq')); assert.equal(programFile(a.data)[11], 0x70);
  a = api(new File([new Uint8Array(255)], 'no.ne6p')); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile('q/Head.ne6p', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x.ne6p', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 150); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 107, 0]), 'Equalizer Mid Freq: 200 Hz');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.deepEqual([...back.data], [...d]);
  const drop = (c) => ({ ...c, extra: undefined }), via = (x) => program.fromCommon(drop(program.toCommon(x)), init()).data, o = init(); P.write(o, 'bar4IU', 5); P.write(o, 'organLevel', 90); assert.deepEqual(['organOn', 'bar1IU', 'bar4IU', 'bar5IU', 'organLevel'].map((k) => P.read(via(o), k)), [1, 8, 5, 0, 90]);
  P.write(o, 'organOn', 0); P.write(o, 'pianoOn', 1); P.write(o, 'type', 2); P.write(o, 'model', 6); P.write(o, 'verbOn', 1); P.write(o, 'verb', 1); P.write(o, 'fx1On', 1); P.write(o, 'fx1Type', 4); assert.deepEqual(['pianoOn', 'organOn', 'type', 'model', 'verb', 'fx1Type', 'fx1Src'].map((k) => P.read(via(o), k)), [1, 0, 2, 6, 1, 4, 1]);
  P.write(o, 'pianoOn', 0); P.write(o, 'synthOn', 1); P.write(o, 'sample', 77); P.write(o, 'decRel', -30); P.write(o, 'attack', 20); assert.deepEqual(['synthOn', 'sample', 'decRel', 'attack'].map((k) => P.read(via(o), k)), [1, 77, -30, 20]);
});
