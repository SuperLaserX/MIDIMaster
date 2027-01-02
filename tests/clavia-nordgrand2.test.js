// Nord Grand 2 (clavia-nordgrand2*.js, clavia-nord-files.js): control changes and NRPNs for the layer in focus, program changes and program files. Our own data
// only; clavia-nordgrand2-emu.test.js compares it with the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf } from '../js/devices/defs/clavia-nordgrand2.js';
import * as D from '../js/devices/defs/clavia-nordgrand2-data.js';

const { P, LAYERS } = D, ctx = { channel: 2 }, { init, recall, whole, follower, SIZE, nameOf, withName, fits, fromFile, programFile } = def._test, [program] = def.objects;
const par = (k) => program.params.find((p) => p.key === k), feed = (d, msgs, follow = follower()) => msgs.reduce((x, m) => follow(m, x, ctx) ?? x, d), send = (k, d) => program.sendParam(par(k), 0, d, ctx), at = (k, v) => [0xb2, P.F[k].cc, D.ccOf(P.F[k], v)];
const GLOBAL = { eqGlobal: 'eq', delGlobal: 'del', compGlobal: 'comp' };
/** Any values; what is Global has one value in all layers, as the unit keeps it. */
const mixed = (seed = 5) => {
  const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); }
  const same = (test) => { for (const f of Object.values(P.F)) if (f.suffix && f.suffix !== 'PA' && test(f.plain)) P.write(d, f.key, P.read(d, `${f.plain}PA`)); };
  for (const [k, part] of Object.entries(GLOBAL)) if (P.read(d, k)) same((x) => x.startsWith(part)); if (!P.read(d, 'verbSend')) same((x) => x === 'wet'); return d;
};

test('a program file: the size of the unit, a sum that fits, and a refusal of all else', () => {
  assert.equal(P.size, 229); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [229, null, true]);
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.ok(P.refuse(b.subarray(0, 220))); assert.match(P.refuse(new Uint8Array(229)), /not a \.ng2p /);
  b[12] = 1; b[14] = 7; const back = fromFile(b, 'x/Two Hands.ng2p'); assert.deepEqual([nameOf(back), placeOf(par('program').get(back) - 1)], ['Two Hands', 'B:22']); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key), hidden = (k) => /^oldDly|Layers$/.test(k); assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!hidden(k)) assert.ok(keys.includes(k), k);
  const before = mixed(9); for (const k of Object.keys(GLOBAL)) P.write(before, k, 0); P.write(before, 'verbSend', 1);
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f || p.max === 0x7fffffff || f.plain === 'soundId') continue; const q = { ...p, ...p.dynamic?.(before) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2), p.max], also = ['type', 'model', 'variation', 'sample'].includes(f.plain) ? [`soundId${f.suffix}`] : [];
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key && !also.includes(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('layers go on and off, and a Global effect is the same in all of them', () => {
  const d = init(), on = () => LAYERS.map((l) => par(`on${l.suffix}`).get(d)); assert.deepEqual(on(), [1, 0, 0, 0]); par('onSB').set(d, 1); par('onPB').set(d, 1); par('onPA').set(d, 0); assert.deepEqual([on(), P.read(d, 'pianoLayers'), P.read(d, 'synthLayers')], [[0, 1, 0, 1], 2, 2]);
  assert.deepEqual(send('onSB', d), [at('synthLayers', 2)]);
  const four = (x, k) => LAYERS.map((l) => P.read(x, k + l.suffix)); par('drivePB').set(d, 9); P.write(d, 'delGlobal', 1); par('delMixSA').set(d, 77); assert.deepEqual([four(d, 'delMix'), four(d, 'drive')], [[77, 77, 77, 77], [0, 9, 0, 0]]);
  const got = feed(init(), [at('eqGlobal', 1), [0xb2, 104, 127], [0xb2, 106, 50]]); assert.deepEqual([four(got, 'eqHigh'), four(got, 'drive')], [[60, 60, 60, 60], [50, 0, 0, 0]]);
});

test('a setting of another layer moves the focus first, both ways; a level needs none', () => {
  const d = init(); for (const [k, n] of Object.entries({ levelPA: 34, levelPB: 56, levelSA: 43, levelSB: 57 })) { P.write(d, k, 90); assert.deepEqual(send(k, d), [[0xb2, n, 90]]); }
  P.write(d, 'octPB', 2); assert.deepEqual(send('octPB', d), [at('pianoFocus', 1), at('octPB', 2)]); assert.equal(P.read(d, 'pianoFocus'), 1); assert.deepEqual(send('octPB', d), [at('octPB', 2)]);
  P.write(d, 'driveSB', 20); assert.deepEqual(send('driveSB', d), [[0xb2, 115, 127], [0xb2, 31, 127], [0xb2, 106, 20]]); assert.deepEqual(send('driveSB', d), [[0xb2, 106, 20]]);
  const got = feed(init(), [[0xb2, 57, 33], [0xb2, 56, 44], [0xb2, 106, 10], [0xb2, 31, 127], [0xb2, 106, 11], [0xb2, 115, 127], [0xb2, 106, 12]]); assert.deepEqual(['levelPB', 'levelSB', 'drivePA', 'driveSA', 'driveSB'].map((k) => P.read(got, k)), [44, 33, 10, 11, 12]);
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  const r = par('decRelSA'); assert.deepEqual([-1, 0, 60].map((v) => [r.format(v), r.parse(r.format(v))]), [['Decay Sustain', -1], ['Sustain', 0], ['Release Sustain', 60]]);
});

test('Send brings another unit to the same settings', () => {
  const all = Object.values(P.F).filter((f) => f.cc !== null && f.cc !== undefined);
  for (const f of all) if (f.plain !== 'sample') for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); }
  for (const seed of [3, 4, 5, 6, 7, 8]) { const d = mixed(seed), msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => m[0] === 0xb2 && m.slice(1).every((b) => b >= 0 && b < 128))); for (const f of all) assert.equal(P.read(got, f.key), P.read(d, f.key), `${seed} ${f.key}`); }
  assert.equal(program.receive([0xb3, 34, 9], init(), ctx), null); assert.equal(program.sendAll.memory, false);
});

test('programs, Live programs, pianos and samples by number', () => {
  assert.deepEqual(recall(109, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(582, 2), [[0xb2, 0, 1], [0xb2, 32, 0], [0xc2, 5]]); assert.deepEqual([recall(0, 2), recall(583, 2)], [[], []]); assert.deepEqual([0, 6, 36, 575].map(placeOf), ['A:11', 'A:21', 'B:11', 'P:66']);
  for (const n of [1, 108, 109, 576, 577, 582]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
  const d = init(), nrpn = (n, hi, lo) => [[0xb2, 99, n >> 7], [0xb2, 98, n & 127], [0xb2, 6, hi], [0xb2, 38, lo]]; P.write(d, 'soundIdPA', 5); par('typePA').set(d, 2); assert.equal(P.read(d, 'soundIdPA'), 0); const v = D.ccOf(P.F.typePA, 2); assert.deepEqual(send('typePA', d), nrpn(288, v >> 7, v & 127));
  par('sampleSA').set(d, 2550); assert.deepEqual(send('sampleSA', d), nrpn(388, 19, 118)); par('sampleFromSA').set(d, 3); assert.equal(P.read(d, 'sampleSA'), 350); assert.deepEqual(send('sampleFromSA', d), nrpn(388, 2, 94)); assert.equal(P.read(feed(init(), nrpn(388, 19, 118)), 'sampleSA'), 2550);
});

test('files: a program, a Live program, a refusal', async () => {
  let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.ng2p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.ng2p']);
  const l = Uint8Array.from(programFile(d)); l[11] = 'l'.charCodeAt(0); a = api(new File([l], 'Live 1.ng2l')); await act('Open file')(a); assert.equal(par('program').get(a.data), 0); assert.equal(P.read(a.data, 'attackSB'), P.read(d, 'attackSB'));
  a = api(new File([new Uint8Array(229)], 'no.ng2p')); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile('q/Head.ng2p', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 200); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0);
  assert.deepEqual([[107, 0], [52, 127], [34, 127], [57, 127], [64, 3]].map(([n, v]) => def.describe([0xb0, n, v])), ['Equalizer Mid Freq: 200 Hz', 'Synth Vibrato and Voices Voice Mode: Mono', 'Piano A Layer Level: 0.0 dB', 'Synth B Layer Level: 0.0 dB', 'Sustain Pedal']);
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.equal(back.data.length, SIZE); assert.deepEqual([...back.data.slice(0, P.size)], [...d.slice(0, P.size)]); assert.equal(nameOf(back.data), 'Same');
  const drop = (c) => ({ ...c, extra: undefined }), via = (x) => program.fromCommon(drop(program.toCommon(x)), init()).data, o = init(), look = (...k) => k.map((x) => P.read(via(o), x));
  for (const [k, v] of Object.entries({ typePA: 2, modelPA: 6, levelPA: 90, verbOn: 1, verb: 4, fx1OnPA: 1, fx1TypePA: 4 })) P.write(o, k, v); assert.deepEqual(look('pianoLayers', 'synthLayers', 'typePA', 'modelPA', 'levelPA', 'verb', 'fx1TypePA', 'fx1OnPA'), [1, 0, 2, 6, 90, 4, 4, 1]);
  for (const [k, v] of Object.entries({ pianoLayers: 0, synthLayers: 2, sampleSB: 777, decRelSB: -30, attackSB: 20, dynamicsSB: 2, voiceSB: 2, glideSB: 2, vibSB: 1, vibAmtSB: 30, vibRateSB: 40, ampOnSB: 1, driveSB: 60 })) P.write(o, k, v);
  assert.deepEqual(look('synthLayers', 'pianoLayers', 'sampleSA', 'decRelSA', 'attackSA', 'dynamicsSA', 'voiceSA', 'glideSA', 'vibAmtSA', 'vibRateSA', 'ampOnSA', 'driveSA'), [1, 0, 777, -30, 20, 2, 2, 2, 30, 40, 1, 60]);
});
