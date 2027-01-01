// Nord Piano 5 (clavia-nordpiano5*.js, clavia-nord-files.js): control changes for the layer in focus, program changes and program files. Our own data only;
// clavia-nordpiano5-emu.test.js compares it with the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordpiano5.js';
import { placeOf } from '../js/devices/defs/clavia-nordpiano-def.js';
import { settle, SPLITTING } from '../js/devices/defs/clavia-nordpiano5-params.js';
import * as D from '../js/devices/defs/clavia-nordpiano5-data.js';

const { P, LAYERS } = D, ctx = { channel: 2 }, { init, recall, whole, SIZE, nameOf, withName, fits, fromFile, programFile } = def._test, [program] = def.objects;
const par = (k) => program.params.find((p) => p.key === k), feed = (d, msgs) => msgs.reduce((x, m) => program.receive(m, x, ctx) ?? x, d), send = (k, d) => program.sendParam(par(k), 0, d, ctx);
const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); } return settle(d); };

test('a program file: the size of the unit, a sum that fits, and a refusal of all else', () => {
  assert.equal(P.size, 281); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [281, null, true]);
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 270)), /version/); assert.match(P.refuse(new Uint8Array(281)), /not a \.np5p /);
  b[12] = 1; b[14] = 7; const back = fromFile(b, 'x/Two Hands.np5p'); assert.deepEqual([nameOf(back), placeOf(par('program').get(back) - 1)], ['Two Hands', 'B:23']); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key), hidden = (k) => /^old|^splitMode$|Layers$/.test(k); assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!hidden(k)) assert.ok(keys.includes(k), k);
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f || p.max === 0xffffffff) continue; const before = mixed(9), q = { ...p, ...p.dynamic?.(before) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2), p.max];
    const also = [...(['type', 'model', 'variation', 'sample'].includes(f.plain) ? [`soundId${f.suffix}`] : []), ...(SPLITTING.has(p.key) ? ['splitMode'] : [])];
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key && !also.includes(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('layers go on and off, and a side makes the split', () => {
  const d = init(), on = () => LAYERS.map((l) => par(`on${l.suffix}`).get(d)); assert.deepEqual(on(), [1, 0, 0, 0]); par('onSB').set(d, 1); par('onPB').set(d, 1); par('onPA').set(d, 0); assert.deepEqual([on(), P.read(d, 'pianoLayers'), P.read(d, 'synthLayers')], [[0, 1, 0, 1], 2, 2]);
  assert.deepEqual(send('onSB', d), [[0xb2, 42, D.ccOf(P.F.synthLayers, 2)]]); const mode = () => P.read(d, 'splitMode'); par('zonePA').set(d, 0); assert.equal(mode(), 0, 'the layer is off'); par('zoneSB').set(d, 1); assert.equal(mode(), 1); par('onSB').set(d, 0); assert.equal(mode(), 0);
  const got = feed(init(), [[0xb2, 55, 0]]); assert.deepEqual([P.read(got, 'zonePA'), P.read(got, 'splitMode')], [0, 1]);
});

test('a setting of another layer moves the focus first, both ways', () => {
  const d = init(); P.write(d, 'levelPA', 90); assert.deepEqual(send('levelPA', d), [[0xb2, 34, 90]]); P.write(d, 'levelPB', 80); assert.deepEqual(send('levelPB', d), [[0xb2, 37, 127], [0xb2, 34, 80]]); assert.equal(P.read(d, 'pianoFocus'), 1); assert.deepEqual(send('levelPB', d), [[0xb2, 34, 80]]);
  P.write(d, 'vibAmtSB', 20); assert.deepEqual(send('vibAmtSB', d), [[0xb2, 57, 127], [0xb2, 76, D.ccOf(P.F.vibAmtSB, 20)]]);
  const got = feed(init(), [[0xb2, 43, 10], [0xb2, 57, 127], [0xb2, 43, 20], [0xb2, 0, 4], [0xb2, 32, 25], [0xc2, 99]]); assert.deepEqual(['levelSA', 'levelSB', 'sampleSA', 'sampleSB'].map((k) => P.read(got, k)), [10, 20, 0, 2599]);
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  assert.deepEqual([par('high').format(60), par('decRelSA').format(0), par('decRelSB').parse('sustain'), par('vibRateSA').format(60)], ['+15.0 dB', 'Sustain', 0, '8.0 Hz']);
});

test('Send brings another unit to the same settings', () => {
  const all = Object.values(P.F).filter((f) => f.cc !== null); assert.equal(new Set(all.map((f) => f.cc)).size, 66);
  for (const f of all) for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); }
  const chosen = LAYERS.flatMap((l) => (l.of === 'piano' ? ['type', 'model', 'variation'] : ['sample']).map((k) => k + l.suffix));
  for (const seed of [3, 4, 5]) { const d = mixed(seed), msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => [0xb2, 0xc2].includes(m[0]) && m.slice(1).every((b) => b >= 0 && b < 128))); for (const k of [...chosen, 'splitMode', ...all.map((f) => f.key)]) assert.equal(P.read(got, k), P.read(d, k), k); }
  assert.equal(program.receive([0xb3, 33, 9], init(), ctx), null); assert.deepEqual(send('delRate', init()), [[0xb2, 94, 64]]);
});

test('programs, Live programs, pianos and samples by number', () => {
  assert.deepEqual(recall(126, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(405, 2), [[0xb2, 0, 6], [0xb2, 32, 0], [0xc2, 4]]); assert.deepEqual([recall(0, 2), recall(406, 2)], [[], []]);
  for (const n of [1, 125, 126, 400, 401, 405]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
  const d = init(); P.write(d, 'soundIdPA', 5); par('typePA').set(d, 2); par('variationPA').set(d, 1); par('modelPA').set(d, 4); assert.equal(P.read(d, 'soundIdPA'), 0); assert.deepEqual(send('modelPA', d), [[0xb2, 0, 3], [0xb2, 32, 2], [0xc2, 24]]);
  par('sampleSA').set(d, 2550); assert.deepEqual(send('sampleSA', d), [[0xb2, 0, 4], [0xb2, 32, 25], [0xc2, 50]]); assert.equal(program.receive([0xc2, 100], feed(init(), [[0xb2, 0, 4]]), ctx), null);
});

test('files: a program, a Live program, a refusal', async () => {
  let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.np5p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.np5p']);
  const l = Uint8Array.from(programFile(d)); l[11] = 'l'.charCodeAt(0); a = api(new File([l], 'Live 1.np5l')); await act('Open file')(a); assert.equal(par('program').get(a.data), 0); assert.equal(P.read(a.data, 'attackSB'), P.read(d, 'attackSB'));
  a = api(new File([new Uint8Array(281)], 'no.np5p')); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile('q/Head.np5p', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 200); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 107, 0]), 'Equalizer Mid Freq: 200 Hz'); assert.equal(def.describe([0xb0, 80, 127]), 'Synth Vibrato and Voices Voice Mode: Mono');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.equal(back.data.length, SIZE); assert.deepEqual([...back.data], [...d]);
  const drop = (c) => ({ ...c, extra: undefined }), via = (x) => program.fromCommon(drop(program.toCommon(x)), init()).data, o = init(), look = (...k) => k.map((x) => P.read(via(o), x));
  for (const [k, v] of Object.entries({ typePA: 2, modelPA: 6, levelPA: 90, verbOn: 1, verb: 4, fx1On: 1, fx1Type: 4, fx1Src: 2 })) P.write(o, k, v); assert.deepEqual(look('pianoLayers', 'synthLayers', 'typePA', 'modelPA', 'levelPA', 'verb', 'fx1Type', 'fx1Src'), [1, 0, 2, 6, 90, 4, 4, 0]);
  for (const [k, v] of Object.entries({ pianoLayers: 0, synthLayers: 2, sampleSB: 777, decRelSB: -30, attackSB: 20, dynamicsSB: 2, voiceSB: 2, glideSB: 2, vibSrcSB: 1, vibAmtSB: 30, vibRateSB: 40, ampOn: 1, ampSrc: 4, ampType: 3, drive: 60 })) P.write(o, k, v);
  assert.deepEqual(look('synthLayers', 'pianoLayers', 'sampleSA', 'decRelSA', 'attackSA', 'dynamicsSA', 'voiceSA', 'glideSA', 'vibAmtSA', 'vibRateSA', 'ampType', 'ampSrc'), [1, 0, 777, -30, 20, 2, 2, 2, 30, 40, 3, 3]);
});
