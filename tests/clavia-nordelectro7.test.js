// Clavia Nord Electro 7 (clavia-nordelectro7*.js, clavia-nord-files.js): control changes, NRPNs, program changes and program files. Our own data
// only; clavia-nordelectro7-emu.test.js compares them with the unit's program 1.40.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf, programFile } from '../js/devices/defs/clavia-nordelectro7.js';
import * as D from '../js/devices/defs/clavia-nordelectro7-data.js';
import { toBase64, fromBase64 } from '../js/core/mainlib/format.js';

const { P } = D, { init, recall, whole, follower, SIZE, nameOf, withName, fits, fromFile } = def._test, [program] = def.objects, ctx = { channel: 2 };
const par = (k) => program.params.find((p) => p.key === k), seen = (k, d) => { const p = par(k); return { ...p, ...p.dynamic?.(d) }; };
const feed = (d, msgs, c = ctx) => { const f = follower(); return msgs.reduce((x, m) => f(m, x, c) ?? x, d); };
/** Every value somewhere inside its range, no two neighbours alike. */
const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); } return d; };
/** Shared effects have the same values in all sections, as in the unit's own files. */
const shared = (d) => { for (const [k, on] of [['delGlobal', /^del(?!Global)/], ['compGlobal', /^comp(?!Global)/]]) if (P.read(d, k)) for (const f of Object.values(P.F)) if (f.suffix === 'O' && on.test(f.plain)) for (const s of 'PS') P.write(d, f.plain + s, P.read(d, f.key)); if (!P.read(d, 'verbSend')) for (const s of 'PS') for (const k of ['wet', 'wetBy', 'wetWheel']) P.write(d, k + s, P.read(d, `${k}O`)); return d; };

test('a program file: the size of the unit, a sum that fits, and a refusal of all else', () => {
  assert.equal(P.size, 380); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [380, null, true]);
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 200)), /version/); assert.match(P.refuse(new Uint8Array(380)), /not a \.ne7p/);
  b[12] = 1; b[14] = 7; const back = fromFile(b, 'x/Two Hands.ne7p'); assert.deepEqual([nameOf(back), placeOf(par('program').get(back) - 1)], ['Two Hands', 'B:23']); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!/^old|^info\d$|Wheel[OPS]?$/.test(k)) assert.ok(keys.includes(k), k);
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f || p.max === 0xffffffff) continue; const d = shared(mixed(9)); P.write(d, 'verbSend', 1); P.write(d, 'delGlobal', 0); P.write(d, 'compGlobal', 0); const before = Uint8Array.from(d), q = { ...p, ...p.dynamic?.(d) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2) + 0, p.max];
    const also = (k) => ({ type: ['pianoId'], model: ['pianoId'], variation: ['pianoId'], sample: ['sampleId'] }[p.key] ?? []).includes(k) || (p.key === 'verbSend' && /^wet/.test(k)) || (p.key === 'delGlobal' && /^del/.test(k)) || (p.key === 'compGlobal' && /^comp/.test(k));
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key && !also(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('shared effects go to all sections; Global takes the section in focus', () => {
  const d = init(); P.write(d, 'verbSend', 1); P.write(d, 'fxFocus', 1); P.write(d, 'delMixP', 99); par('delGlobal').set(d, 1); assert.deepEqual(['O', 'P', 'S'].map((s) => P.read(d, `delMix${s}`)), [99, 99, 99]); par('delFbS').set(d, 12); assert.equal(P.read(d, 'delFbO'), 12);
  par('wetO').set(d, 5); assert.equal(P.read(d, 'wetS'), 38); par('verbSend').set(d, 0); assert.equal(P.read(d, 'wetO'), 38); par('wetO').set(d, 5); assert.equal(P.read(d, 'wetS'), 5);
});

test('presets and samples are lists of numbers, never number boxes', () => {
  const d = init(); P.write(d, 'mode', 0); P.write(d, 'sampleId', 5); const from = par('sampleFrom'), sample = par('sample'), list = () => sample.dynamic(d).options;
  assert.deepEqual([par('preset').options.length, par('preset').options[3199]], [3200, [3199, '3200']]); assert.deepEqual([from.options.length, from.options.at(-1)], [164, [163, '16301 to 16384']]);
  sample.set(d, 42); from.set(d, 3); assert.deepEqual([P.read(d, 'sample'), P.read(d, 'sampleId'), from.get(d), list()[42], list().length], [342, 0, 3, [342, '343'], 100]); from.set(d, 163); assert.deepEqual([P.read(d, 'sample'), list().at(-1)], [16342, [16383, '16384']]); sample.set(d, 16383); from.set(d, 163); assert.equal(P.read(d, 'sample'), 16383);
  from.set(d, 3); assert.deepEqual(program.sendParam(from, 3, d, ctx).map((m) => m.slice(1)), [[99, 3], [98, 4], [6, 2], [38, 127 & P.read(d, 'sample')]]); P.write(d, 'mode', 1); assert.equal(from.dynamic(d).hidden, sample.dynamic(d).hidden);
});

test('typed text finds its value', () => {
  for (const mode of [0, 1, 2]) { const d = init(); P.write(d, 'mode', mode); P.write(d, 'filterOn', 1); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); } }
  assert.equal(par('delRateO').format(par('delRateO').parse('400 ms')), '400 ms'); assert.deepEqual([par('highO').format(60), par('decay').format(127), par('mix').format(-20), par('balance').format(15), par('fmFb').format(28)], ['+15.0 dB', 'Sustain', '-10.0', '+10.0', '10.0']);
  const d = init(); P.write(d, 'type', 3); assert.equal(seen('timbre', d).options[7][1], 'Soft + Treble + Brilliant'); assert.equal(D.MODULATOR.length, 43); assert.equal(D.CARRIER.length, 33); assert.deepEqual([D.ATTACK.length, D.DECAY.length], [128, 128]);
});

test('every value of a setting with a control change goes out and comes back', () => {
  const all = Object.values(P.F).filter((f) => f.cc !== null && !['rotSpeed', 'sample'].includes(f.plain)); for (const f of all) { for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128, `${f.key} ${v}`); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); } assert.equal(D.valueOf(f, 0), f.lo); }
});

test('Send brings another unit to the same settings', () => {
  for (let seed = 1; seed < 40; seed++) {
    const d = shared(mixed(seed)), msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => m[0] === 0xb2 && m.slice(1).every((b) => b >= 0 && b < 128)));
    for (const f of Object.values(P.F)) {
      if (f.cc === null) continue; const organ = P.read(d, 'organ'), mode = P.read(d, 'mode'); if (f.plain === 'vibB3' ? [1, 2, 3].includes(organ) : f.plain === 'vibVox' ? organ !== 1 : f.plain === 'vibFarf' ? organ !== 2 : f.plain === 'freq' ? mode === 2 : f.plain === 'fmAmt' ? mode !== 2 : false) continue;
      assert.equal(P.read(got, f.key), P.read(d, f.key), `${seed} ${f.key}`);
    }
  }
});

test('the preset and the section come into focus first; a section that is off gets nothing', () => {
  const d = init(), out = (k, v, x = d) => { par(k).set(x, v); return program.sendParam(par(k), v, x, ctx); }; assert.deepEqual(out('bar1I', 0), [[0xb2, 16, 0]]); assert.deepEqual(out('bar1II', 0), [[0xb2, 59, 127], [0xb2, 16, 0]]); assert.deepEqual(out('organOctL', 6), [[0xb2, 12, 127]]); assert.deepEqual(out('organOctU', 6), [[0xb2, 59, 0], [0xb2, 12, 127]]);
  P.write(d, 'set1', 0); assert.deepEqual(out('vibI', 1), [[0xb2, 65, 127], [0xb2, 44, 127]]); assert.deepEqual(out('fx1RateP', 127), []); out('pianoOn', 1); assert.deepEqual(out('fx1RateP', 127), [[0xb2, 31, 64], [0xb2, 86, 127]]); assert.equal(P.read(d, 'fxFocus'), 1);
  assert.deepEqual(out('wetO', 9), [[0xb2, 113, 9]]); assert.deepEqual(out('split', 1), []); assert.deepEqual(out('rotSpeed', 1), [[0xb2, 55, 2]]); assert.deepEqual(out('delRateP', 200).at(-1), [0xb2, 94, 1]); assert.deepEqual(out('sample', 300), [[0xb2, 99, 3], [0xb2, 98, 4], [0xb2, 6, 2], [0xb2, 38, 44]]);
  assert.deepEqual([out('vibB3', 5), out('vibVox', 2)], [[[0xb2, 60, 127]], []]); P.write(d, 'organ', 1); assert.deepEqual(out('vibVox', 2), [[0xb2, 60, 127]]); P.write(d, 'mode', 2); assert.deepEqual([out('freq', 9), out('fmAmt', 9)], [[], [[0xb2, 76, 9]]]);
});

test('what the unit sends goes to what is in focus', () => {
  const got = feed(init(), [[0xb2, 59, 127], [0xb2, 16, 0], [0xb2, 12, 0], [0xb2, 31, 127], [0xb2, 79, 127], [0xb2, 55, 3], [0xb2, 55, 4], [0xb2, 99, 3], [0xb2, 98, 18], [0xb2, 6, 0], [0xb2, 38, 127], [0xb2, 76, 7], [0xb2, 11, 9], [0xb2, 99, 2], [0xb2, 98, 25], [0xb2, 6, 0], [0xb2, 38, 127]]);
  assert.deepEqual(['bar1I', 'bar1II', 'organOctU', 'organOctL', 'fx1OnO', 'fx1OnS', 'rotSpeed', 'mode', 'fmAmt', 'freq'].map((k) => P.read(got, k)), [8, 0, 0, -6, 0, 1, 2, 2, 7, 64]); assert.deepEqual([got[par('pedal').offset], got[par('fxBypass').offset]], [9, 1]);
  assert.equal(follower()([0xb3, 9, 9], got, ctx), null); const live = feed(init(), [[0xb2, 65, 0], [0xb2, 16, 0]]); assert.deepEqual([P.read(live, 'set1'), P.read(live, 'bar1I')], [0, 8]); assert.equal(follower()([0xb2, 94, 86], init(), ctx), null);
});

test('programs and Live programs by number', () => {
  assert.deepEqual([placeOf(0), placeOf(25), placeOf(499)], ['A:11', 'B:11', 'T:55']); assert.deepEqual(recall(126, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(505, 2), [[0xb2, 0, 1], [0xb2, 32, 0], [0xc2, 4]]); assert.deepEqual([recall(0, 2), recall(506, 2)], [[], []]);
  for (const n of [1, 125, 126, 500, 501, 505]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n); assert.equal(follower()([0xc2, 125], init(), ctx), null);
});

test('files: a program, a Live program, a bundle of the wrong kind, a refusal', async () => {
  let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.ne7p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); assert.equal(P.read(a.data, 'bar3II'), P.read(d, 'bar3II')); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.ne7p']);
  const live = Uint8Array.from(programFile(d)); live[11] = 0x6c; a = api(new File([live], 'Live 1.ne7l')); await act('Open file')(a); assert.equal(par('program').get(a.data), 0); assert.equal(P.read(a.data, 'freq'), P.read(d, 'freq')); assert.equal(programFile(a.data)[11], 0x70);
  a = api(new File([new Uint8Array(380)], 'no.ne7p')); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile('q/Head.ne7p', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x.ne7p', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 250); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 107, 0]), 'EQ / Amp Mid Freq: 200 Hz');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.equal(back.data.length, SIZE); assert.deepEqual([...back.data], [...d]);
  const drop = (c) => ({ ...c, extra: undefined }), via = (x) => program.fromCommon(drop(program.toCommon(x)), init()).data, is = (o, ks) => { const x = via(o); assert.deepEqual(ks.map((k) => P.read(x, k)), ks.map((k) => P.read(o, k))); }, o = init(); P.write(o, 'bar4I', 5); P.write(o, 'organLevel', 90); is(o, ['organOn', 'bar1I', 'bar4I', 'bar5I', 'organLevel']);
  P.write(o, 'organOn', 0); P.write(o, 'pianoOn', 1); P.write(o, 'type', 2); P.write(o, 'model', 6); P.write(o, 'verbOn', 1); P.write(o, 'verb', 4); P.write(o, 'fx1OnP', 1); P.write(o, 'fx1TypeP', 2); P.write(o, 'fx1AmtP', 80); is(o, ['pianoOn', 'organOn', 'synthOn', 'type', 'model', 'verb', 'fx1TypeP', 'fx1AmtP']);
  P.write(o, 'pianoOn', 0); P.write(o, 'synthOn', 1); P.write(o, 'mode', 1); for (const [k, v] of Object.entries({ waveA: 2, waveB: 2, semi: -12, detune: 6, mix: -10, freq: 50, res: 30, envAmt: 90, attack: 20, decay: 60, sustain: 40, release: 33, decay2: 70, sustain2: 10, voice: 2, glide: 2, track: 3 })) P.write(o, k, v); is(o, ['synthOn', 'mode', 'waveA', 'waveB', 'semi', 'detune', 'mix', 'freq', 'res', 'envAmt', 'attack', 'decay', 'sustain', 'release', 'decay2', 'sustain2', 'voice', 'glide', 'track']);
  P.write(o, 'mode', 2); P.write(o, 'fmAmt', 60); P.write(o, 'modB', 7); is(o, ['mode', 'fmAmt', 'modB']); P.write(o, 'mode', 0); P.write(o, 'sample', 777); is(o, ['mode', 'sample']);
});

test('Head Library: a program is kept without the play controls', () => {
  const d = shared(mixed(3)), c = program.toCommon(d), kept = fromBase64(c.extra.program); assert.equal(kept.length, P.size + 36); const same = [...kept];
  for (const old of [kept, Uint8Array.from([...same, 9, 9])]) { const got = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(old) } }, null).data; assert.equal(got.length, SIZE); assert.deepEqual([...got.slice(0, P.size + 36)], same); assert.deepEqual(['wheel', 'volume', 'pan', 'swell'].map((k) => got[par(k).offset]), [0, 127, 64, 127]); assert.ok(fits(got)); }
  const bad = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(kept.subarray(0, 99)) } }, null).data; assert.ok(fits(bad));
});
