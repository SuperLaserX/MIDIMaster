// Clavia Nord Stage 4 (clavia-nordstage4*.js, clavia-nord-cbin.js, clavia-nord-controls.js): control changes, NRPNs, program and preset files. Our own
// data only; clavia-nordstage4-emu.test.js compares them with the unit's program 1.66.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf, programFile, presetFile, withPreset } from '../js/devices/defs/clavia-nordstage4.js';
import * as D from '../js/devices/defs/clavia-nordstage4-data.js';
import { toBase64, fromBase64 } from '../js/core/mainlib/format.js';
import { hasCc } from '../js/devices/defs/clavia-nord-controls.js';
import { shares } from '../js/devices/defs/clavia-nordstage4-params.js';

const { P, PRESETS } = D, { init, recall, whole, follower, SIZE, nameOf, withName, fits, fromFile } = def._test, [program] = def.objects, ctx = { channel: 2 };
const par = (k) => program.params.find((p) => p.key === k), seen = (k, d) => { const p = par(k); return { ...p, ...p.dynamic?.(d) }; };
const feed = (d, msgs) => { const f = follower(); return msgs.reduce((x, m) => f(m, x, ctx) ?? x, d); };
const GROUPS = Object.keys(P.F).filter((k) => /Group$|Global$|^group/.test(k)), PART = /^(patAcc|patDur|patPan)/;
/** Every value somewhere inside its range, no two neighbours alike; without groups, so that each layer has its own. */
const mixed = (seed = 5, grouped = false) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, PART.test(f.plain) ? (n * 40503) & 0x15555555 : f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); f.morph.forEach((_, i) => { n = (n * 7919 + 13) % 104729; P.setMorph(d, f.key, i, (n % 9) - 4); }); } if (!grouped) for (const k of GROUPS) P.write(d, k, 0); return d; };

test('sizes of the unit, a sum that fits, and a refusal of all else', () => {
  assert.deepEqual([P.size, SIZE, ...Object.values(PRESETS).map((k) => k.size)], [868, 914, 183, 195, 541]); const d = mixed(), b = programFile(d); assert.equal(b.length, 868); assert.equal(P.refuse(b), null); assert.ok(fits(d));
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 500)), /version/); assert.match(P.refuse(new Uint8Array(868)), /not a \.ns4p/);
  const back = fromFile(b, 'x/Two Hands.ns4p'); assert.equal(nameOf(back), 'Two Hands'); assert.deepEqual([...programFile(back)], [...b]);
});

test('signed values are stored as they are', () => {
  const d = init(), f = P.F.trans; for (const v of [-6, -1, 0, 6]) { P.write(d, 'trans', v); assert.equal(P.read(d, 'trans'), v); } P.write(d, 'trans', -1); const at = f.at, bits = [0, 1, 2, 3].map((i) => (d[(at + i) >> 3] >> (7 - ((at + i) & 7))) & 1); assert.deepEqual(bits, [1, 1, 1, 1]);
  P.write(d, 'patAccSA', -2147483648); assert.equal(P.read(d, 'patAccSA'), -2147483648); P.write(d, 'highO', -60); assert.equal(P.read(d, 'highO'), -60);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key), held = new Set(keys); assert.equal(held.size, keys.length);
  for (const f of Object.values(P.F)) { if (!D.KEPT.test(f.key) && !PART.test(f.key)) assert.ok(held.has(f.key), f.key); if (!D.KEPT.test(f.key)) f.morph.forEach((_, i) => assert.ok(held.has(`m${'WTP'[i]}${f.key}`), f.key)); }
  const before = mixed(9), all = Object.keys(P.F);
  for (const p of program.params) {
    if (!p.get || p.key === 'program' || p.max === 0xffffffff) continue; const q = { ...p, ...p.dynamic?.(before) }, vals = q.options ? q.options.map(([v]) => v).filter((_, i, l) => i < 3 || i === l.length - 1) : [p.min, Math.round((p.min + p.max) / 2), p.max], x = Uint8Array.from(before);
    for (const v of vals) { p.set(x, v); if (!/^(bank|cat|wave)S/.test(p.key)) assert.equal(p.get(x), v, `${p.key} ${v}`); }
    if (GROUPS.includes(p.key) || p.morph !== undefined) continue; const also = /^bank/.test(p.key) ? ['cat', 'wave'] : /^cat/.test(p.key) ? ['wave'] : []; const own = P.F[p.key] ? p.key : p.key.startsWith('sampleCat') ? p.key.replace('Cat', 'Id') : p.key.replace(/\d+(S.)$/, '$1');
    for (const k of all) if (k !== own && !also.some((a) => k === a + own.slice(-2))) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`);
  }
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  assert.equal(seen('delRateSB', d).format(seen('delRateSB', d).parse('400 ms')), '400 ms'); assert.equal(par('highO').format(60), '+15.0 dB'); assert.equal(par('panB').format(-60), 'L 10.0'); assert.equal(par('freqSA').format(127), '32 kHz'); P.write(d, 'arpClkSA', 1); assert.equal(seen('arpRateSA', d).format(127), '1/32');
});

test('waveforms, samples and steps', () => {
  const d = init(); assert.deepEqual(seen('waveSA', d).options.map(([, l]) => l)[2], 'Saw'); par('waveSA').set(d, 6); par('bankSA').set(d, 1); assert.equal(seen('waveSA', d).label, 'Partial'); par('bankSA').set(d, 0); par('catSA').set(d, 7); assert.equal(P.read(d, 'waveSA'), 0);
  P.write(d, 'modeSA', 0); par('sampleCatSA').set(d, 3); par('sampleIdSA').set(d, 9); assert.equal(P.read(d, 'sampleIdSA'), 309); assert.equal(seen('waveSA', d).hidden, true);
  par('patDur1SA').set(d, 3); par('patDur16SA').set(d, 2); assert.equal(P.read(d, 'patDurSA') >>> 0, 0x80000003); assert.equal(par('patDur16SA').get(d), 2); assert.equal(seen('patDur9SA', d).hidden, true); par('patLenSA').set(d, 16); assert.notEqual(seen('patDur16SA', d).hidden, true); assert.equal(P.read(d, 'patLenSA'), 15);
});

test('Group and Global: one value for all their layers', () => {
  const d = mixed(3); par('pianoGroup').set(d, 1); for (const k of ['fx1Amt', 'verb', 'delRate']) assert.equal(P.read(d, `${k}PA`), P.read(d, `${k}PB`)); assert.notEqual(P.read(d, 'fx1AmtSA'), P.read(d, 'fx1AmtSB'));
  par('compPB').set(d, 11); assert.equal(P.read(d, 'compPA'), 11); par('verbGlobal').set(d, 1); par('wetSC').set(d, 99); assert.deepEqual(D.CHAINS.map((s) => P.read(d, `wet${s}`)), Array(6).fill(99)); par('mWwetO').set(d, -5); assert.equal(P.morph(d, 'wetSB', 0), -5);
  par('groupFilter').set(d, 1); par('freqSB').set(d, 40); assert.equal(P.read(d, 'freqSC'), 40); assert.equal(shares(d, P.F.ampASA).length, 1); assert.equal(shares(d, P.F.freqASA).length, 3);
});

test('every value of a setting with a controller goes out and comes back', () => {
  for (const f of Object.values(P.F)) if (hasCc(f) && f.plain !== 'sampleId') for (let v = f.lo; v <= f.hi; v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); }
  const own = new Set(Object.values(P.F).filter(hasCc).map((f) => f.cc)); assert.equal(own.size, 150); assert.ok(![...own].some((n) => n > 119 && n < 256));
});

test('Send brings another unit to the same settings, in both scenes, with and without groups', () => {
  for (const [seed, sc, grouped] of [[1, 0, false], [2, 1, false], [4, 0, true]]) {
    const d = mixed(seed, grouped); P.write(d, 'scene', sc); if (grouped) for (const f of Object.values(P.F)) if (f.suffix) for (const s of shares(d, f)) P.write(d, f.plain + s, P.read(d, f.key));
    const msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => m.length === 3 && m[0] === 0xb2 && m[1] < 120 && m[2] < 128)); assert.ok(msgs.length < 2600, String(msgs.length));
    for (const f of Object.values(P.F)) if (hasCc(f)) assert.equal(P.read(got, f.key), P.read(d, f.key), `${seed} ${f.key}`);
  }
});

test('a setting of another layer moves the focus first; a layer that is off gets nothing', () => {
  const d = init(); P.write(d, 'synthLayersI', 3); P.write(d, 'freqSB', 64); assert.deepEqual(program.sendParam(par('freqSB'), 64, d, ctx), [[0xb2, 115, 64], [0xb2, 59, 64]]); assert.equal(P.read(d, 'synthFocusI'), 1); assert.deepEqual(program.sendParam(par('freqSB'), 64, d, ctx), [[0xb2, 59, 64]]);
  assert.deepEqual(program.sendParam(par('freqSC'), 64, d, ctx), []); assert.deepEqual(program.sendParam(par('tempo'), 90, d, ctx), []); assert.deepEqual(program.sendParam(par('mWfreqSB'), 5, d, ctx), []);
  P.write(d, 'fx1TypeSA', 11); assert.deepEqual(program.sendParam(par('fx1TypeSA'), 11, d, ctx), [[0xb2, 31, 127], [0xb2, 115, 0], [0xb2, 99, 2], [0xb2, 98, 65], [0xb2, 6, 0], [0xb2, 38, 127]]);
  P.write(d, 'modeSA', 0); par('sampleCatSA').set(d, 20); par('sampleIdSA').set(d, 1); assert.deepEqual(program.sendParam(par('sampleCatSA'), 20, d, ctx), [[0xb2, 99, 3], [0xb2, 98, 4], [0xb2, 6, 15], [0xb2, 38, 81]]);
  P.write(d, 'delGlobal', 1); assert.equal(program.sendParam(par('delMixPB'), 3, d, ctx).length, 1); const got = feed(init(), [[0xb2, 8, 127], [0xb2, 31, 64], [0xb2, 112, 127], [0xb2, 113, 20], [0xb2, 1, 9], [0xb2, 87, 127]]); assert.deepEqual(['wheel', 'volume', 'pan', 'swell', 'vibPedal', 'pumpPedal'].map((k) => program.sendParam(par(k), 0, got, ctx)[0].slice(1)), [[1, 9], [7, 127], [10, 64], [4, 127], [15, 0], [87, 127]]); assert.deepEqual([P.read(got, 'scene'), P.read(got, 'wetPB'), P.read(got, 'wetPA')], [1, 20, 20]); assert.equal(program.receive([0xb3, 113, 9], d, ctx), null);
});

test('Speed and Stop Mode of the rotary speaker share control change 108', () => {
  for (const [speed, stop, n] of [[0, 0, 43], [1, 0, 127], [0, 1, 0], [1, 1, 85]]) { const d = init(); P.write(d, 'rotSpeed', speed); P.write(d, 'stopMode', stop); for (const k of ['rotSpeed', 'stopMode']) assert.deepEqual(program.sendParam(par(k), 0, d, ctx), [[0xb2, 108, n]]); const got = feed(mixed(8), whole(d, 2)); assert.deepEqual([P.read(got, 'rotSpeed'), P.read(got, 'stopMode')], [speed, stop]); }
});

test('programs and Live programs by number', () => {
  assert.deepEqual([placeOf(0), placeOf(9), placeOf(64), placeOf(511)], ['A:11', 'A:22', 'B:11', 'H:88']); assert.deepEqual(recall(129, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(520, 2), [[0xb2, 0, 1], [0xb2, 32, 0], [0xc2, 7]]); assert.deepEqual([recall(0, 2), recall(521, 2)], [[], []]);
  for (const n of [1, 128, 129, 512, 513, 520]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
});

test('files: a program, presets of each section, a refusal', async () => {
  let saved = null; const said = [], api = (file, answer) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push([k, t]), form: async () => answer, setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = withName(mixed(3), 'My Sound');
  let a = api(new File([programFile(d)], 'My Sound.ns4p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.ns4p']);
  for (const kind of Object.keys(PRESETS)) {
    const b = presetFile(d, kind), K = PRESETS[kind]; assert.equal(K.refuse(b), null); const o = withPreset(init(), kind, b); for (const k of Object.keys(K.F)) assert.equal(P.read(o, k), P.read(d, k), k); assert.equal(P.morph(o, Object.keys(K.F).find((k) => K.F[k].m), 1), P.morph(d, Object.keys(K.F).find((k) => K.F[k].m), 1));
    a = api(new File([b], `P.${kind}`)); await act('Open preset')(a); assert.equal(said.at(-1)[0], 'good'); a = api(null, { k: kind }); a.data = d; await act('Save preset')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...b], `My Sound.${kind}`]);
  }
  a = api(new File([new Uint8Array(868)], 'no.ns4p')); await act('Open file')(a); assert.equal(said.at(-1)[0], 'warn'); const [it] = def.readFile('q/Head.ns4p', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x.ns4p', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const d0 = mixed(), all = [...whole(d0, 0), ...program.params.flatMap((p) => { const d = Uint8Array.from(d0); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 1000); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 59, 127]), 'Filter Frequency: 32 kHz');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'); assert.deepEqual([...program.fromCommon(program.toCommon(d)).data], [...d]);
  const f = program.fromCommon({ kind: 'patch', name: 'Two Saws', voice: { mode: 'mono', portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', coarse: 0, level: 1 }, { wave: 'saw', coarse: 7, level: 1 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.3, keyTrack: 1, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } }, amp: { level: 1, env: { attack: 0.1, decay: 0, sustain: 1, release: 0.3 } }, lfo: [{ wave: 'saw-down', rate: 0.4 }], effects: { delay: { type: 'ping', time: 0.4, level: 0.5 }, reverb: { type: 'hall', level: 0.4 } } }, init()).data;
  const g = (k) => P.read(f, k); assert.deepEqual([g('synthOnI'), g('organOnI'), g('bankSA'), g('catSA'), g('waveSA'), g('voiceSA'), g('filterSA'), g('freqAmtSA'), g('ampDSA'), g('lfoWaveSA'), g('pongSA'), g('verbSA'), nameOf(f)], [1, 0, 0, 5, 2, 1, 5, 64, 127, 1, 1, 8, 'Two Saws']); assert.ok(fits(f));
  const e = program.toCommon(f); assert.deepEqual([e.osc[1].coarse, e.filter.type, e.effects.delay.time > 390 && e.effects.delay.time < 410], [7, 'hpf', true]);
  const o = program.fromCommon({ kind: 'patch', name: 'Org', osc: [-12, 0, 12].map((coarse) => ({ wave: 'sine', coarse, level: 1 })) }, init()).data; assert.deepEqual([P.read(o, 'organOnI'), P.read(o, 'bar1OA'), P.read(o, 'bar2OA'), P.read(o, 'bar4OA')], [1, 8, 0, 8]);
  const w = program.fromCommon({ kind: 'patch', name: 'W', osc: [{ wave: 'rom:Marimba', coarse: 0, level: 1 }] }, init()).data; assert.deepEqual([P.read(w, 'bankSA'), P.read(w, 'catSA'), P.read(w, 'waveSA')], [3, 0, 4]);
});

test('Head Library: a program is kept without the play controls; one of an earlier version still loads', () => {
  const d = mixed(3), c = program.toCommon(d), kept = fromBase64(c.extra.program); assert.equal(kept.length, P.size + 36); const same = [...kept];
  // The record as it was: the same places, then 5 play controls.
  for (const old of [Uint8Array.from([...same, ...Array(5).fill(9)]), kept]) { const got = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(old) } }, null).data; assert.equal(got.length, SIZE); assert.deepEqual([...got.slice(0, P.size + 36)], same); assert.deepEqual(['wheel', 'volume', 'pan', 'swell'].map((k) => got[par(k).offset]), [0, 127, 64, 127]); assert.ok(fits(got)); }
  const bad = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(kept.subarray(0, 99)) } }, null).data; assert.ok(fits(bad));
});
