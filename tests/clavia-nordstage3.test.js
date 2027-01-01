// Clavia Nord Stage 3 (clavia-nordstage3*.js, clavia-nord-cbin.js): control changes and program files. Our own data only; clavia-nordstage3-emu.test.js
// compares both with the unit's program 2.64.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { placeOf, programFile, withSynth } from '../js/devices/defs/clavia-nordstage3.js';
import * as D from '../js/devices/defs/clavia-nordstage3-data.js';
import { toBase64, fromBase64 } from '../js/core/mainlib/format.js';
import { crc32, getBits, setBits, soundsOf } from '../js/devices/defs/clavia-nord-cbin.js';
import { presetName } from '../js/devices/defs/clavia-nordstage3-params.js';

const { P, Y } = D, { init, recall, whole, SIZE, nameOf, withName, fits, fromFile } = def._test, [program] = def.objects, ctx = { channel: 2 };
const par = (k) => program.params.find((p) => p.key === k), seen = (k, d) => { const p = par(k); return { ...p, ...p.dynamic?.(d) }; };
const feed = (d, msgs, c = ctx) => msgs.reduce((x, m) => program.receive(m, x, c) ?? x, d);
/** Every value somewhere inside its range, no two neighbours alike. */
const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); if (f.plain === 'delRate') P.write(d, f.key, n & 0x3f80); f.morph.forEach((_, i) => { n = (n * 7919 + 13) % 104729; P.setMorph(d, f.key, i, (n % 9) - 4); }); } return d; };

test('bits of any width, at any place', () => {
  const d = new Uint8Array(16); for (const [at, n, v] of [[3, 32, 0xfedcba98], [35, 14, 9999], [49, 1, 1], [50, 7, 77], [57, 32, 1]]) { setBits(d, at, n, v); assert.equal(getBits(d, at, n), v); } assert.equal(getBits(d, 3, 32), 0xfedcba98); assert.equal(getBits(d, 35, 14), 9999);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a program file: sizes of the unit, a sum that fits, and a refusal of all else', () => {
  assert.deepEqual([P.size, Y.size, SIZE], [592, 102, 639]); const d = mixed(), b = programFile(d); assert.equal(b.length, 592); assert.equal(P.refuse(b), null); assert.ok(fits(d));
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 500)), /version/); assert.match(P.refuse(new Uint8Array(592)), /not a \.ns3f/); assert.match(Y.refuse(b), /not a \.ns3y/);
  const back = fromFile(b, 'x/Two Hands.ns3f'); assert.equal(nameOf(back), 'Two Hands'); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); const held = new Set(program.params.map((p) => p.key));
  for (const f of Object.values(P.F)) if (!/^(n\d|presetId)[AB]$/.test(f.key)) assert.ok(held.has(f.key), f.key);
  for (const f of Object.values(P.F)) f.morph.forEach((_, i) => assert.ok(held.has(`m${'WTP'[i]}${f.key}`), f.key));
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f || p.max === 0xffffffff) continue; const d = mixed(9), before = Uint8Array.from(d), q = { ...p, ...p.dynamic?.(d) }, vals = q.options ? q.options.map(([v]) => v) : [p.min, Math.round((p.min + p.max) / 2), p.max];
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); if (!/^(bank|wave)/.test(p.key)) assert.equal(p.get(x), v, `${p.key} ${v}`); const also = { panels: ['focus'], focus: ['panels'] }[p.key] ?? (/^bank/.test(p.key) ? [`wave${f.suffix}`, `sampleId${f.suffix}`] : /^wave/.test(p.key) ? [`sampleId${f.suffix}`] : /^(type|model|variation)[AB]/.test(p.key) ? [`pianoId${f.suffix}`] : []); for (const k of Object.keys(P.F)) if (k !== p.key && !also.includes(k)) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  assert.equal(seen('delRateA', d).format(seen('delRateA', d).parse('400 ms')), '400 ms'); assert.equal(seen('freqA', d).parse('1 kHz'), seen('freqA', d).parse('1000 Hz')); assert.equal(par('highA').format(60), '+15.0 dB'); assert.equal(par('highA').format(-59), '-14.8 dB');
  P.write(d, 'arpClkA', 1); assert.equal(seen('arpRateA', d).format(127), '1/32'); P.write(d, 'typeA', 3); assert.equal(seen('pianoEqA', d).options[7][1], 'Soft+Treble+Brilliant');
});

test('every value of a setting with a control change goes out and comes back', () => {
  for (const f of Object.values(P.F)) if (f.cc !== null && f.cc < 128) { for (let v = f.lo; v <= Math.min(f.hi, 400); v += f.plain === 'delRate' ? 128 : 1) { const n = D.ccOf(f, v); if (f.plain === 'wave' && v > 127) { assert.equal(n, null); continue; } assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); } if (f.plain !== 'wave') assert.equal(D.valueOf(f, 0), f.lo, f.key); }
  const own = Object.values(P.F).filter((f) => f.cc !== null && f.cc < 128 && f.suffix !== 'B' && !f.suffix.startsWith('II') && f.suffix !== 'IB').map((f) => f.cc); assert.equal(new Set(own).size, own.length); assert.equal(own.length, 103);
});

test('Send brings another unit to the same settings', () => {
  for (const panels of [1, 2, 3]) {
    const d = mixed(panels); P.write(d, 'panels', panels); P.write(d, 'focus', panels === 2 ? 1 : 0); for (const s of 'AB') { P.write(d, `wave${s}`, 5); }
    const msgs = whole(d, 2), got = feed(init(), msgs); assert.ok(msgs.every((m) => m.length === 3 && m[0] === 0xb2 && m[1] < 120 && m[2] < 128)); assert.equal(P.read(got, 'focus'), P.read(d, 'focus'));
    for (const f of Object.values(P.F)) if (f.cc !== null && f.cc < 128 && (!f.suffix || panels & (f.suffix.endsWith('A') ? 1 : 2))) assert.equal(P.read(got, f.key), P.read(d, f.key), `${panels} ${f.key}`);
  }
});

test('a setting of the other panel moves the focus first; a panel that is off gets nothing', () => {
  const d = init(); P.write(d, 'panels', 3); P.write(d, 'freqB', 64); assert.deepEqual(program.sendParam(par('freqB'), 64, d, ctx), [[0xb2, 8, 127], [0xb2, 59, 64]]); assert.equal(P.read(d, 'focus'), 1);
  assert.deepEqual(program.sendParam(par('freqB'), 64, d, ctx), [[0xb2, 59, 64]]); assert.deepEqual(program.sendParam(par('tempo'), 90, d, ctx), []); assert.deepEqual(program.sendParam(par('mWfreqB'), 5, d, ctx), []);
  P.write(d, 'panels', 1); assert.deepEqual(program.sendParam(par('freqB'), 64, d, ctx), []); assert.equal(program.receive([0xb3, 59, 9], d, ctx), null);
  const got = feed(init(), [[0xb2, 6, 127], [0xb2, 8, 127], [0xb2, 15, 40], [0xb2, 16, 0], [0xb2, 1, 9]]); assert.deepEqual([P.read(got, 'panels'), P.read(got, 'focus'), P.read(got, 'organPresetB'), P.read(got, 'bar1IIB'), P.read(got, 'bar1IB'), par('wheel').offset && got[par('wheel').offset]], [3, 1, 1, 0, 8, 9]);
  // In the program of the unit, not in the list of its manual: volume, pan, swell.
  assert.deepEqual(['volume', 'pan', 'swell'].map((k) => [par(k).get?.(got) ?? got[par(k).offset], ...program.sendParam(par(k), 0, got, ctx)]), [[127, [0xb2, 7, 127]], [64, [0xb2, 10, 64]], [127, [0xb2, 4, 127]]]);
});

test('programs and Live programs by number', () => {
  assert.deepEqual([placeOf(0), placeOf(25), placeOf(399)], ['A:11', 'B:11', 'P:55']); assert.deepEqual(recall(126, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(405, 2), [[0xb2, 0, 6], [0xb2, 32, 0], [0xc2, 4]]); assert.deepEqual([recall(0, 2), recall(406, 2)], [[], []]);
  for (const n of [1, 125, 126, 400, 401, 405]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n);
});

test('files: one program, a synth preset, a bundle, a refusal', async () => {
  let saved = null; const said = [], api = (file, answer) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push([k, t]), form: async () => answer, setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.ns3f')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); assert.equal(P.read(a.data, 'freqB'), P.read(d, 'freqB')); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.ns3f']);
  const y = Y.blank(); Y.write(y, 'freq', 33); Y.setMorph(y, 'freq', 1, -7); a = api(new File([Y.file(y)], 'Dark One.ns3y')); await act('Open synth preset')(a); assert.deepEqual([P.read(a.data, 'freqA'), P.morph(a.data, 'freqA', 1), P.read(a.data, 'synthOnA'), presetName(a.data, 'A')], [33, -7, 1, 'Dark One']); assert.equal(P.read(withSynth(d, 'B', y, 'x'), 'freqB'), 33);
  a = api(new File([new Uint8Array(592)], 'no.ns3f')); await act('Open file')(a); assert.equal(said.at(-1)[0], 'warn');
  assert.equal((await soundsOf(new File([programFile(d)], 'a.ns3f'), ['ns3f'])).length, 1); const [it] = def.readFile('q/Head.ns3f', programFile(d)); assert.deepEqual([it.object, it.name, it.label], ['program', 'Head', 'Program A:11']); assert.equal(def.readFile('x.ns3f', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 300); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 59, 127]), 'Filter Frequency: 21 kHz');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'); const back = program.fromCommon(program.toCommon(d)); assert.deepEqual([...back.data], [...d]);
  const f = program.fromCommon({ kind: 'patch', name: 'Two Saws', voice: { mode: 'mono', portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', coarse: 0, level: 1 }, { wave: 'saw', coarse: 7, level: 1 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.3, keyTrack: 1, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } }, amp: { level: 1, env: { attack: 0.1, decay: 0, sustain: 1, release: 0.3 } }, lfo: [{ wave: 'saw-down', rate: 0.4 }], effects: { delay: { type: 'ping', time: 0.4, level: 0.5 }, reverb: { type: 'hall', level: 0.4 } } }, init()).data;
  const g = (k) => P.read(f, k); assert.deepEqual([g('synthOnA'), g('organOnA'), g('bankA'), g('waveA'), g('configA'), g('pitchA'), g('voiceA'), g('filterA'), g('freqModA'), g('ampDA'), g('lfoWaveA'), g('pongA'), g('verbA'), nameOf(f)], [1, 0, 0, 2, 4, 19, 2, 5, 30, 127, 2, 1, 4, 'Two Saws']); assert.ok(fits(f));
  const e = program.toCommon(f); assert.deepEqual([e.osc[1].coarse, e.filter.type, e.effects.delay.time > 390 && e.effects.delay.time < 410], [7, 'hpf', true]);
  const o = program.fromCommon({ kind: 'patch', name: 'Org', osc: [-12, 0, 12].map((coarse) => ({ wave: 'sine', coarse, level: 1 })) }, init()).data; assert.deepEqual([P.read(o, 'organOnA'), P.read(o, 'bar1IA'), P.read(o, 'bar2IA'), P.read(o, 'bar4IA')], [1, 8, 0, 8]);
});

test('Head Library: a program is kept without the play controls; one of an earlier version still loads', () => {
  const d = mixed(3), c = program.toCommon(d), kept = fromBase64(c.extra.program); assert.equal(kept.length, P.size + 36); const same = [...kept];
  // The record as it was: the same places, then 8 play controls.
  for (const old of [Uint8Array.from([...same, ...Array(8).fill(9)]), kept]) { const got = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(old) } }, null).data; assert.equal(got.length, SIZE); assert.deepEqual([...got.slice(0, P.size + 36)], same); assert.deepEqual(['wheel', 'volume', 'pan', 'swell'].map((k) => got[par(k).offset]), [0, 127, 64, 127]); assert.ok(fits(got)); }
  const bad = program.fromCommon({ ...c, extra: { ...c.extra, program: toBase64(kept.subarray(0, 99)) } }, null).data; assert.ok(fits(bad));
});
