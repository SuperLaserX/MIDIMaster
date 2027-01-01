// Nord Piano 4 and Nord Grand (clavia-nordpiano*.js, clavia-nordgrand.js, clavia-nord-files.js): control changes, program changes and program files. Our own data
// only; clavia-nordpiano-emu.test.js compares them with each unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import piano4 from '../js/devices/defs/clavia-nordpiano4.js';
import grand from '../js/devices/defs/clavia-nordgrand.js';
import { placeOf } from '../js/devices/defs/clavia-nordpiano-def.js';
import * as D from '../js/devices/defs/clavia-nordpiano-data.js';

const ctx = { channel: 2 };
for (const [def, ending, live] of [[piano4, 'np4p', 'np4l'], [grand, 'ngp', 'ngl']]) {
  const { P, init, recall, whole, SIZE, nameOf, withName, fits, fromFile, programFile } = def._test, [program] = def.objects, own = (t) => `${def.name}: ${t}`;
  const par = (k) => program.params.find((p) => p.key === k), feed = (d, msgs) => msgs.reduce((x, m) => program.receive(m, x, ctx) ?? x, d);
  const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); } return d; };

  test(own('a program file: the size of the unit, a sum that fits, and a refusal of all else'), () => {
    assert.equal(P.size, 134); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [134, null, true]);
    const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 120)), /version/); assert.match(P.refuse(new Uint8Array(134)), new RegExp(`not a \\.${ending} `));
    b[12] = 1; b[14] = 7; const back = fromFile(b, `x/Two Hands.${ending}`); assert.deepEqual([nameOf(back), placeOf(par('program').get(back) - 1)], ['Two Hands', 'B:23']); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
  });

  test(own('every control shows a value and sets it, and nothing else'), () => {
    const keys = program.params.map((p) => p.key), also = { split: ['splitMode', 'pianoZone', 'synthZone'], splitAt: ['oldSplitAt'], type: ['pianoId'], model: ['pianoId'], variation: ['pianoId'], sample: ['sampleId'] };
    assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!/^old/.test(k) && !also.split.includes(k)) assert.ok(keys.includes(k), k);
    for (const p of program.params) {
      if (!P.F[p.key] || p.max === 0xffffffff) continue; const before = mixed(9), q = { ...p, ...p.dynamic?.(before) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2), p.max];
      for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key && !also[p.key]?.includes(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
    }
  });

  test(own('the split gives each section its side'), () => {
    const d = init(), sides = (v) => { par('split').set(d, v); return ['splitMode', 'pianoZone', 'synthZone'].map((k) => P.read(d, k)); }; assert.deepEqual([sides(1), sides(2), sides(0)], [[1, 0, 1], [1, 1, 0], [0, 2, 2]]);
    const got = feed(init(), [[0xb2, 3, 127]]); assert.deepEqual([P.read(got, 'split'), P.read(got, 'pianoZone')], [2, 1]);
  });

  test(own('typed text finds its value'), () => {
    const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
    assert.equal(par('delRate').format(par('delRate').parse('400 ms')), '400 ms'); assert.deepEqual([par('high').format(60), par('decRel').format(0), par('decRel').parse('sustain')], ['+15.0 dB', 'Sustain', 0]);
  });

  test(own('Send brings another unit to the same settings'), () => {
    const all = Object.values(P.F).filter((f) => f.cc !== null); assert.equal(all.length, 54); assert.equal(new Set(all.map((f) => f.cc)).size, 54);
    for (const f of all) for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); }
    for (const seed of [3, 4, 5]) { const d = mixed(seed), msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => [0xb2, 0xc2].includes(m[0]) && m.slice(1).every((b) => b >= 0 && b < 128))); for (const k of ['type', 'model', 'variation', 'sample', ...all.map((f) => f.key)]) assert.equal(P.read(got, k), P.read(d, k), k); }
    assert.equal(program.receive([0xb3, 33, 9], init(), ctx), null); assert.deepEqual(program.sendParam(par('delRate'), 0, init(), ctx), [[0xb2, 94, 64]]); assert.deepEqual(program.sendParam(par('trans'), 0, init(), ctx), [[0xb2, 12, D.ccOf(P.F.trans, 1)]]);
  });

  test(own('programs, Live programs, pianos and samples by number'), () => {
    assert.deepEqual([placeOf(0), placeOf(25), placeOf(399)], ['A:11', 'B:11', 'P:55']); assert.deepEqual(recall(126, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(405, 2), [[0xb2, 0, 6], [0xb2, 32, 0], [0xc2, 4]]); assert.deepEqual([recall(0, 2), recall(406, 2)], [[], []]);
    for (const n of [1, 125, 126, 400, 401, 405]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
    const d = init(); P.write(d, 'pianoId', 5); par('type').set(d, 2); par('variation').set(d, 1); par('model').set(d, 4); assert.equal(P.read(d, 'pianoId'), 0); assert.deepEqual(program.sendParam(par('model'), 4, d, ctx), [[0xb2, 0, 3], [0xb2, 32, 2], [0xc2, 24]]);
    par('sample').set(d, 250); assert.deepEqual(program.sendParam(par('sample'), 250, d, ctx), [[0xb2, 0, 4], [0xb2, 32, 2], [0xc2, 50]]); assert.equal(program.receive([0xc2, 100], feed(init(), [[0xb2, 0, 4]]), ctx), null);
  });

  test(own('files: a program, a Live program, a refusal'), async () => {
    let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
    let a = api(new File([programFile(d)], `My Sound.${ending}`)); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], `My Sound.${ending}`]);
    const l = Uint8Array.from(programFile(d)); [...live].forEach((c, i) => { l[8 + i] = c.charCodeAt(0); }); a = api(new File([l], `Live 1.${live}`)); await act('Open file')(a); assert.equal(par('program').get(a.data), 0); assert.equal(P.read(a.data, 'freq'), P.read(d, 'freq')); assert.deepEqual([...programFile(a.data).subarray(8, 12)], [...programFile(d).subarray(8, 12)]);
    a = api(new File([new Uint8Array(134)], `no.${ending}`)); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile(`q/Head.${ending}`, programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x', new Uint8Array(9)), null);
  });

  test(own('nothing here is System Exclusive'), () => {
    const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 100); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
    assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 107, 0]), 'Equalizer Mid Freq: 200 Hz');
  });

  test(own('Head Library: exact between two units, sensible from a foreign sound'), () => {
    const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.equal(back.data.length, SIZE); assert.deepEqual([...back.data], [...d]);
    const drop = (c) => ({ ...c, extra: undefined }), via = (x) => program.fromCommon(drop(program.toCommon(x)), init()).data, o = init(), look = (...k) => k.map((x) => P.read(via(o), x));
    for (const [k, v] of Object.entries({ type: 2, model: 6, pianoLevel: 90, verbOn: 1, verb: 1, fx1On: 1, fx1Type: 4 })) P.write(o, k, v); assert.deepEqual(look('pianoOn', 'synthOn', 'type', 'model', 'pianoLevel', 'verb', 'fx1Type', 'fx1Src'), [1, 0, 2, 6, 90, 1, 4, D.PIANO]);
    for (const [k, v] of Object.entries({ pianoOn: 0, synthOn: 1, sample: 77, decRel: -30, attack: 20, dynOn: 1, dynamics: 2, ampOn: 1, ampSrc: D.SYNTH, ampType: 3, drive: 60 })) P.write(o, k, v); assert.deepEqual(look('synthOn', 'pianoOn', 'sample', 'decRel', 'attack', 'dynamics', 'ampType', 'ampSrc'), [1, 0, 77, -30, 20, 2, 3, D.SYNTH]);
  });
}

test('a file of the Piano 4 is not one of the Grand; both forms of the Piano 4 open', () => {
  const b = piano4._test.programFile(piano4._test.init()); assert.match(grand._test.P.refuse(b), /not a \.ngp /); b[20] = b[47] = 101; const d = piano4._test.fromFile(b, 'x'), again = piano4._test.programFile(d); assert.equal(piano4._test.P.refuse(again), null); assert.deepEqual([again[20], again[47]], [101, 101]);
  b[47] = 102; assert.match(piano4._test.P.refuse(b), /version/); assert.equal(grand.objects[0].fromCommon(piano4.objects[0].toCommon(piano4._test.init())).data.length, grand._test.SIZE);
});
